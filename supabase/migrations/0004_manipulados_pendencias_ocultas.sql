-- =====================================================================
-- CONCILIAÇÃO DE MANIPULADOS — 0004 (o que podia passar despercebido)
--
-- 1. Linha inválida do arquivo vira pendência: status REGISTRO_INVALIDO.
-- 2. Pendência cujo registro SUMIU do arquivo numa reimportação não é mais
--    "resolvida automaticamente": vira A_CONFIRMAR e bloqueia o fechamento.
--    (Se o registro só passou a fazer parte de outro resultado — protocolo
--    corrigido, pedido completado — continua resolvendo sozinha.)
-- 3. Fechamento com a regra "só o mês" avisa quando o mês seguinte falta.
--
-- Aditivo e idempotente. Depende da 0001–0003.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Novo status de resultado
-- ---------------------------------------------------------------------
alter table mani_conciliacao_resultados drop constraint if exists mani_conciliacao_resultados_status_check;
alter table mani_conciliacao_resultados add constraint mani_conciliacao_resultados_status_check check (status in (
  'CONCILIADO', 'PENDENTE_VINCULO_SAAS', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX',
  'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA',
  'DUPLICIDADE_POTENCIAL', 'CONFLITO_VINCULO', 'AGUARDANDO_ARQUIVO', 'REGISTRO_INVALIDO'));

-- ---------------------------------------------------------------------
-- 2. Nova situação de pendência
-- ---------------------------------------------------------------------
alter table mani_pendencias drop constraint if exists mani_pendencias_situacao_check;
alter table mani_pendencias add constraint mani_pendencias_situacao_check
  check (situacao in ('ABERTA', 'EM_ANALISE', 'BAIXADA', 'RESOLVIDA', 'A_CONFIRMAR'));

-- Tipos de baixa: registro inválido pode ser corrigido na origem ou ser cancelado.
create or replace function mani_baixa_permitida(p_categoria text, p_tipo text)
returns boolean language sql immutable as $$
  select case p_tipo
    when 'CORRECAO_VINCULO'        then p_categoria in ('PENDENTE_VINCULO_SAAS', 'CONFLITO_VINCULO', 'PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX')
    when 'CORRECAO_ORIGEM'         then p_categoria in ('PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA', 'DUPLICIDADE_POTENCIAL', 'REGISTRO_INVALIDO')
    when 'DIVERGENCIA_JUSTIFICADA' then p_categoria in ('DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA')
    when 'REGISTRO_CANCELADO'      then p_categoria in ('LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR', 'REGISTRO_INVALIDO')
    when 'DUPLICIDADE_CONFIRMADA'  then p_categoria in ('DUPLICIDADE_POTENCIAL')
    when 'EXCECAO_APROVADA'        then true
    else false end;
$$;

-- Baixa também vale para pendência "a confirmar" (registro sumido conferido).
create or replace function mani_baixar_pendencia(p_id uuid, p_tipo text, p_motivo text, p_justificativa text)
returns void language plpgsql security definer set search_path = public as $$
declare p mani_pendencias%rowtype; v_papel text;
begin
  select * into p from mani_pendencias where id = p_id for update;
  if not found or p.org_id not in (select auth_org_ids()) then raise exception 'Pendência não encontrada.'; end if;
  v_papel := mani_exigir_papel(p.org_id, array['ADMIN', 'FINANCEIRO'], 'dar baixa em pendência');
  if p_tipo = 'EXCECAO_APROVADA' and v_papel <> 'ADMIN' then raise exception 'Exceção aprovada exige papel Administrador.'; end if;
  if mani_periodo_fechado(p.org_id, p.competencia) then raise exception 'Período fechado: reabra para dar baixa.'; end if;
  if p.situacao not in ('ABERTA', 'EM_ANALISE', 'A_CONFIRMAR') then raise exception 'Só pendências abertas ou em análise podem receber baixa (situação atual: %).', p.situacao; end if;
  if coalesce(btrim(p_motivo), '') = '' then raise exception 'Motivo obrigatório.'; end if;
  if length(coalesce(btrim(p_justificativa), '')) < 15 then raise exception 'Justificativa obrigatória (mínimo 15 caracteres).'; end if;
  if not mani_baixa_permitida(p.categoria, p_tipo) then
    raise exception 'Tipo de baixa "%" não se aplica a uma pendência de %.', p_tipo, p.categoria;
  end if;

  update mani_pendencias set situacao = 'BAIXADA', resolucao_tipo = p_tipo, resolucao_motivo = btrim(p_motivo),
         resolucao_justificativa = btrim(p_justificativa), resolvida_por = auth.uid(), resolvida_em = now(), atualizada_em = now()
   where id = p_id;
  perform mani_evento(p.org_id, 'BAIXA_MANUAL', p.competencia, 'pendencia', p.id::text, p.chave,
    p.situacao || ' (' || p.categoria || ')', 'BAIXADA — ' || p_tipo, btrim(p_justificativa),
    jsonb_build_object('motivo', btrim(p_motivo), 'tipo', p_tipo));
end $$;

-- ---------------------------------------------------------------------
-- 3. Sincronização: registro sumido ≠ resolvido
-- ---------------------------------------------------------------------
create or replace function mani_sincronizar_pendencias(p_execucao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid; v_comp date;
  v_abertas int := 0; v_reabertas int := 0; v_resolvidas int := 0; v_sumidas int := 0;
  r record;
begin
  select org_id, competencia into v_org, v_comp from mani_conciliacao_execucoes where id = p_execucao;
  if v_org is null or v_org not in (select auth_org_ids()) then raise exception 'Execução inválida.'; end if;

  for r in
    select x.*, coalesce(abs(x.diferenca_centavos), x.valor_floracell_centavos, x.valor_linx_centavos) as valor
      from mani_conciliacao_resultados x
     where x.execucao_id = p_execucao and x.status not in ('CONCILIADO', 'AGUARDANDO_ARQUIVO')
  loop
    declare p mani_pendencias%rowtype;
    begin
      select * into p from mani_pendencias where org_id = v_org and competencia = v_comp and chave = r.chave;
      if not found then
        insert into mani_pendencias (org_id, competencia, chave, categoria, erro_operacional, resultado_id, venda, protocolo,
                                     origem, filial, valor_centavos, motivo)
        values (v_org, v_comp, r.chave, r.status, r.erro_operacional, r.id, r.venda, r.protocolo, r.origem, r.filial, r.valor, r.motivos[1])
        returning * into p;
        v_abertas := v_abertas + 1;
        perform mani_evento(v_org, 'PENDENCIA_ABERTA', v_comp, 'pendencia', p.id::text, r.chave, null, r.status, null);
      else
        if p.situacao in ('RESOLVIDA', 'A_CONFIRMAR') or (p.situacao = 'BAIXADA' and p.categoria <> r.status) then
          perform mani_evento(v_org, 'PENDENCIA_REABERTA', v_comp, 'pendencia', p.id::text, r.chave,
            p.situacao || ' (' || p.categoria || ')', 'ABERTA (' || r.status || ')', null,
            jsonb_build_object('automatica', true, 'motivo', case when p.situacao = 'BAIXADA'
              then 'A natureza da pendência mudou: a baixa anterior não vale mais.' else 'Voltou a aparecer no reprocessamento.' end));
          update mani_pendencias set situacao = 'ABERTA', resolvida_em = null, resolucao_tipo = null,
                 resolucao_motivo = null, resolucao_justificativa = null, resolvida_por = null where id = p.id;
          v_reabertas := v_reabertas + 1;
        end if;
        update mani_pendencias set categoria = r.status, erro_operacional = r.erro_operacional, resultado_id = r.id,
               venda = r.venda, protocolo = r.protocolo, origem = r.origem, filial = r.filial, valor_centavos = r.valor,
               motivo = r.motivos[1], atualizada_em = now()
         where id = p.id;
      end if;
    end;
  end loop;

  -- Pendências que não estão mais entre os não conciliados.
  for r in
    select p.*, x.status as status_novo,
           -- O registro de origem ainda existe em algum resultado desta execução?
           -- (identidade natural: loja + cupom no Linx; loja + venda na Floracell)
           (
             not exists (
               select 1 from mani_conciliacao_resultados ant
                 join mani_linx_registros la on la.id = any(ant.linx_ids)
                where ant.id = p.resultado_id
                  and not exists (
                    select 1 from mani_conciliacao_resultados nv
                      join mani_linx_registros ln on ln.id = any(nv.linx_ids)
                     where nv.execucao_id = p_execucao
                       and ln.cd_filial is not distinct from la.cd_filial and ln.nr_ecf is not distinct from la.nr_ecf))
             and not exists (
               select 1 from mani_conciliacao_resultados ant
                 join mani_floracell_registros fa on fa.id = any(ant.floracell_ids)
                where ant.id = p.resultado_id
                  and not exists (
                    select 1 from mani_conciliacao_resultados nv
                      join mani_floracell_registros fn on fn.id = any(nv.floracell_ids)
                     where nv.execucao_id = p_execucao
                       and fn.filial_convenio is not distinct from fa.filial_convenio and fn.venda is not distinct from fa.venda))
           ) as origem_presente
      from mani_pendencias p
      left join mani_conciliacao_resultados x on x.execucao_id = p_execucao and x.chave = p.chave
     where p.org_id = v_org and p.competencia = v_comp and p.situacao not in ('RESOLVIDA', 'A_CONFIRMAR')
       and (x.id is null or x.status in ('CONCILIADO', 'AGUARDANDO_ARQUIVO'))
  loop
    if r.status_novo is null and not r.origem_presente then
      -- Sumiu do arquivo: não resolve sozinha.
      update mani_pendencias set situacao = 'A_CONFIRMAR', atualizada_em = now(),
             motivo = 'O registro não está mais no arquivo vigente (sumiu numa reimportação). Confira antes de encerrar.'
       where id = r.id;
      v_sumidas := v_sumidas + 1;
      perform mani_evento(v_org, 'PENDENCIA_A_CONFIRMAR', v_comp, 'pendencia', r.id::text, r.chave,
        r.situacao || ' (' || r.categoria || ')', 'A_CONFIRMAR', null, jsonb_build_object('automatica', true));
    else
      update mani_pendencias set situacao = 'RESOLVIDA', resolvida_em = now(), atualizada_em = now(),
             resolucao_tipo = case when r.situacao = 'BAIXADA' then r.resolucao_tipo else 'AUTOMATICA' end,
             resolucao_motivo = coalesce(r.resolucao_motivo, case
               when r.status_novo = 'CONCILIADO' then 'Conciliada no reprocessamento.'
               when r.status_novo = 'AGUARDANDO_ARQUIVO' then 'Passou a aguardar arquivo de outro período.'
               else 'O registro passou a fazer parte de outro resultado.' end)
       where id = r.id;
      v_resolvidas := v_resolvidas + 1;
      perform mani_evento(v_org, 'PENDENCIA_RESOLVIDA', v_comp, 'pendencia', r.id::text, r.chave,
        r.situacao || ' (' || r.categoria || ')', coalesce(r.status_novo, 'parte de outro resultado'), null,
        jsonb_build_object('automatica', true));
    end if;
  end loop;

  return jsonb_build_object('abertas', v_abertas, 'reabertas', v_reabertas, 'resolvidas', v_resolvidas, 'a_confirmar', v_sumidas);
end $$;

-- ---------------------------------------------------------------------
-- 4. Fechamento: "a confirmar" bloqueia; aviso da janela "só o mês"
-- ---------------------------------------------------------------------
create or replace function mani_verificar_fechamento(p_org uuid, p_comp date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_exec mani_conciliacao_execucoes%rowtype;
  v_itens jsonb := '[]'::jsonb;
  v_ok boolean;
  v_ult timestamptz;
  v_n int;
  v_janela int;
  add_item text;
begin
  if p_org not in (select auth_org_ids()) then raise exception 'Empresa inválida.'; end if;

  -- 1. Arquivos do mês
  v_ok := exists (select 1 from mani_lotes where org_id = p_org and competencia = p_comp and fonte = 'LINX' and status <> 'SUBSTITUIDO');
  v_itens := v_itens || jsonb_build_object('item', 'Linx do mês importado', 'ok', v_ok, 'critico', true);
  v_ok := exists (select 1 from mani_lotes where org_id = p_org and competencia = p_comp and fonte = 'FLORACELL' and status <> 'SUBSTITUIDO');
  v_itens := v_itens || jsonb_build_object('item', 'Floracell do mês importada', 'ok', v_ok, 'critico', true);

  -- 2. Processamento vigente e atualizado
  select * into v_exec from mani_conciliacao_execucoes where org_id = p_org and competencia = p_comp and vigente;
  v_itens := v_itens || jsonb_build_object('item', 'Conciliação processada', 'ok', v_exec.id is not null, 'critico', true);

  if v_exec.id is not null then
    v_janela := coalesce((v_exec.config->>'janela_meses')::int, 1);
    select greatest(
      (select max(criado_em) from mani_lotes where org_id = p_org
         and competencia between (p_comp - make_interval(months => v_janela))::date and (p_comp + make_interval(months => v_janela))::date),
      (select max(atualizado_em) from mani_pedidos where org_id = p_org),
      (select atualizado_em from mani_config where org_id = p_org)) into v_ult;
    v_itens := v_itens || jsonb_build_object('item', 'Processamento posterior à última importação, pedido ou regra',
      'ok', v_ult is null or v_exec.criado_em >= v_ult, 'critico', true,
      'detalhe', 'Reprocesse a conciliação se algo mudou depois do último processamento.');

    v_n := coalesce((v_exec.contagens->>'AGUARDANDO_ARQUIVO')::int, 0);
    v_itens := v_itens || jsonb_build_object('item', 'Períodos vizinhos importados (nada aguardando arquivo)', 'ok', v_n = 0, 'critico', true,
      'detalhe', v_n || ' venda(s) aguardando arquivo de outro período.');
  end if;

  -- 3. Pendências críticas: conflitos e duplicidades resolvidos ou formalmente justificados
  select count(*) into v_n from mani_pendencias where org_id = p_org and competencia = p_comp
     and categoria in ('CONFLITO_VINCULO', 'DUPLICIDADE_POTENCIAL') and situacao in ('ABERTA', 'EM_ANALISE');
  v_itens := v_itens || jsonb_build_object('item', 'Conflitos e duplicidades resolvidos ou justificados', 'ok', v_n = 0, 'critico', true,
    'detalhe', v_n || ' pendência(s) crítica(s) em aberto.');

  -- 3b. Registros que sumiram do arquivo numa reimportação: alguém precisa conferir.
  select count(*) into v_n from mani_pendencias where org_id = p_org and competencia = p_comp and situacao = 'A_CONFIRMAR';
  v_itens := v_itens || jsonb_build_object('item', 'Registros que sumiram do arquivo conferidos', 'ok', v_n = 0, 'critico', true,
    'detalhe', v_n || ' pendência(s) cujo registro não está mais no arquivo vigente.');

  -- 3c. Janela "só o mês": o mês seguinte pode ter vendas do fim deste.
  if v_exec.id is not null and coalesce((v_exec.config->>'janela_meses')::int, 1) = 0 then
    v_itens := v_itens || jsonb_build_object('item', 'Mês seguinte importado (vendas do fim do mês podem estar nele)',
      'ok', exists (select 1 from mani_lotes where org_id = p_org and competencia = (p_comp + interval '1 month')::date and status <> 'SUBSTITUIDO'),
      'critico', false,
      'detalhe', 'Com a regra "só o mês", uma venda de fim de mês lançada no mês seguinte aparece como não localizada. Fechado, o mês não se corrige sozinho.');
  end if;

  -- 4. Informativo: pendências remanescentes (não impedem, entram na fotografia)
  select count(*) into v_n from mani_pendencias where org_id = p_org and competencia = p_comp and situacao in ('ABERTA', 'EM_ANALISE');
  v_itens := v_itens || jsonb_build_object('item', 'Pendências em aberto (entram como remanescentes)', 'ok', v_n = 0, 'critico', false,
    'detalhe', v_n || ' pendência(s) em aberto.');

  return jsonb_build_object(
    'pode_fechar', not exists (select 1 from jsonb_array_elements(v_itens) e where (e->>'critico')::boolean and not (e->>'ok')::boolean),
    'itens', v_itens, 'execucao_id', v_exec.id, 'fechado', mani_periodo_fechado(p_org, p_comp));
end $$;

create or replace function mani_fechar_periodo(p_org uuid, p_comp date, p_observacao text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v jsonb; v_exec mani_conciliacao_execucoes%rowtype; v_id uuid; v_versao int; v_resumo jsonb;
begin
  perform mani_exigir_papel(p_org, array['ADMIN', 'FINANCEIRO'], 'fechar o período');
  perform pg_advisory_xact_lock(hashtext('mani_fech' || p_org::text || p_comp::text));
  if mani_periodo_fechado(p_org, p_comp) then raise exception 'Período já está fechado.'; end if;
  v := mani_verificar_fechamento(p_org, p_comp);
  if not (v->>'pode_fechar')::boolean then
    raise exception 'Fechamento bloqueado: %', (select string_agg(e->>'item', '; ') from jsonb_array_elements(v->'itens') e
                                                   where (e->>'critico')::boolean and not (e->>'ok')::boolean);
  end if;
  select * into v_exec from mani_conciliacao_execucoes where id = (v->>'execucao_id')::uuid;
  select coalesce(max(versao), 0) + 1 into v_versao from mani_fechamentos where org_id = p_org and competencia = p_comp;

  select jsonb_build_object(
    'contagens', v_exec.contagens, 'total_resultados', v_exec.total, 'lotes', v_exec.lotes, 'motor', v_exec.motor_versao,
    'config', v_exec.config,
    'registros_linx', (select coalesce(sum(total_linhas), 0) from mani_lotes where org_id = p_org and competencia = p_comp and fonte = 'LINX' and status <> 'SUBSTITUIDO'),
    'registros_floracell', (select coalesce(sum(total_linhas), 0) from mani_lotes where org_id = p_org and competencia = p_comp and fonte = 'FLORACELL' and status <> 'SUBSTITUIDO'),
    'pedidos_saas', (select count(distinct u) from mani_conciliacao_resultados r, unnest(r.pedido_ids) u where r.execucao_id = v_exec.id),
    'valor_conciliado_centavos', (select coalesce(sum(valor_floracell_centavos), 0) from mani_conciliacao_resultados where execucao_id = v_exec.id and status = 'CONCILIADO'),
    'valor_linx_centavos', (select coalesce(sum(valor_linx_centavos), 0) from mani_conciliacao_resultados where execucao_id = v_exec.id),
    'valor_floracell_centavos', (select coalesce(sum(valor_floracell_centavos), 0) from mani_conciliacao_resultados where execucao_id = v_exec.id),
    'pendencias_abertas', (select count(*) from mani_pendencias where org_id = p_org and competencia = p_comp and situacao in ('ABERTA', 'EM_ANALISE', 'A_CONFIRMAR')),
    'pendencias_baixadas', (select count(*) from mani_pendencias where org_id = p_org and competencia = p_comp and situacao = 'BAIXADA'),
    'checklist', v->'itens') into v_resumo;

  insert into mani_fechamentos (org_id, competencia, versao, execucao_id, resumo, pendencias, observacao)
  values (p_org, p_comp, v_versao, v_exec.id, v_resumo,
          coalesce((select jsonb_agg(jsonb_build_object('chave', chave, 'categoria', categoria, 'situacao', situacao,
                      'resolucao_tipo', resolucao_tipo, 'valor_centavos', valor_centavos, 'responsavel', responsavel))
                    from mani_pendencias where org_id = p_org and competencia = p_comp), '[]'::jsonb),
          nullif(btrim(p_observacao), ''))
  returning id into v_id;

  perform mani_evento(p_org, 'FECHAMENTO', p_comp, 'fechamento', v_id::text, null, 'ABERTO', 'FECHADO v' || v_versao,
    nullif(btrim(p_observacao), ''), jsonb_build_object('execucao', v_exec.id));
  return v_id;
end $$;
