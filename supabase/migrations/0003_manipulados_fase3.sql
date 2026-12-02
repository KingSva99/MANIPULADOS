-- =====================================================================
-- CONCILIAÇÃO DE MANIPULADOS — FASE 3 (gestão, pendências, fechamento, auditoria)
--
-- Aditivo, prefixo `mani_`, idempotente. Depende da 0001 e 0002.
--
-- Princípios:
-- * A conciliação NUNCA é alterada à mão. Uma baixa manual muda a situação
--   da PENDÊNCIA (com motivo, justificativa e autor), não o resultado.
-- * Auditoria (mani_eventos) só é escrita por funções do banco; ninguém
--   insere, altera ou apaga eventos pelo app.
-- * Pendências, baixas e fechamentos só mudam por funções que conferem o
--   papel de quem chama.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. PAPÉIS — derivados da tabela de vínculos existente (sem permissão paralela)
-- ---------------------------------------------------------------------
create or replace function mani_papel(p_org uuid)
returns text
language sql stable security definer
set search_path = public
as $$
  select coalesce((
    select case
      when lower(m.role::text) in ('owner', 'admin', 'administrador', 'dono', 'proprietario') then 'ADMIN'
      when lower(m.role::text) in ('financeiro', 'finance', 'financas') then 'FINANCEIRO'
      when lower(m.role::text) in ('gerente', 'gestor', 'manager') then 'GERENTE'
      else 'VENDEDOR'
    end
    from memberships m
    where m.user_id = auth.uid() and m.org_id = p_org
    order by case
      when lower(m.role::text) in ('owner', 'admin', 'administrador', 'dono', 'proprietario') then 1
      when lower(m.role::text) in ('financeiro', 'finance', 'financas') then 2
      when lower(m.role::text) in ('gerente', 'gestor', 'manager') then 3 else 4 end
    limit 1), 'NENHUM');
$$;

create or replace function mani_exigir_papel(p_org uuid, p_papeis text[], p_acao text)
returns text language plpgsql stable security definer set search_path = public as $$
declare v text := mani_papel(p_org);
begin
  if v = 'NENHUM' then raise exception 'Usuário não pertence a esta empresa.'; end if;
  if not (v = any (p_papeis)) then
    raise exception 'Sem permissão para %: seu papel é % (exigido: %).', p_acao, v, array_to_string(p_papeis, ' ou ');
  end if;
  return v;
end $$;

-- ---------------------------------------------------------------------
-- 1. AUDITORIA — eventos imutáveis
-- ---------------------------------------------------------------------
create table if not exists mani_eventos (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  criado_em      timestamptz not null default now(),
  usuario        uuid default auth.uid(),
  usuario_email  text,
  tipo           text not null,
  competencia    date,
  entidade       text,
  entidade_id    text,
  chave          text,
  valor_anterior text,
  valor_novo     text,
  justificativa  text,
  detalhes       jsonb not null default '{}'::jsonb
);
create index if not exists ix_mani_eventos_org on mani_eventos (org_id, criado_em desc);
create index if not exists ix_mani_eventos_ent on mani_eventos (entidade, entidade_id);

create or replace function mani_evento(
  p_org uuid, p_tipo text, p_competencia date, p_entidade text, p_entidade_id text, p_chave text,
  p_anterior text, p_novo text, p_justificativa text, p_detalhes jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into mani_eventos (org_id, tipo, competencia, entidade, entidade_id, chave, valor_anterior, valor_novo,
                            justificativa, detalhes, usuario, usuario_email)
  values (p_org, p_tipo, p_competencia, p_entidade, p_entidade_id, p_chave, p_anterior, p_novo, p_justificativa,
          coalesce(p_detalhes, '{}'::jsonb), auth.uid(),
          nullif(current_setting('request.jwt.claims', true), '')::json->>'email');
end $$;

-- ---------------------------------------------------------------------
-- 2. FECHAMENTOS (criado antes dos gatilhos que o consultam)
-- ---------------------------------------------------------------------
create table if not exists mani_fechamentos (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references organizations(id) on delete cascade,
  competencia       date not null,
  versao            integer not null,
  situacao          text not null default 'FECHADO' check (situacao in ('FECHADO', 'REABERTO')),
  execucao_id       uuid not null references mani_conciliacao_execucoes(id),
  resumo            jsonb not null,
  pendencias        jsonb not null default '[]'::jsonb,   -- fotografia das pendências no fechamento
  observacao        text,
  fechado_em        timestamptz not null default now(),
  fechado_por       uuid default auth.uid(),
  reaberto_em       timestamptz,
  reaberto_por      uuid,
  motivo_reabertura text,
  unique (org_id, competencia, versao)
);
create unique index if not exists ux_mani_fech_ativo on mani_fechamentos (org_id, competencia) where situacao = 'FECHADO';

create or replace function mani_periodo_fechado(p_org uuid, p_comp date)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from mani_fechamentos where org_id = p_org and competencia = p_comp and situacao = 'FECHADO');
$$;

-- ---------------------------------------------------------------------
-- 3. GATILHOS DE AUDITORIA E BLOQUEIO
-- ---------------------------------------------------------------------

-- Importação: só Financeiro/Admin, nunca em período fechado; gera evento.
create or replace function mani_tg_lote() returns trigger language plpgsql security definer set search_path = public as $$
declare v_arq record;
begin
  if tg_op = 'INSERT' then
    perform mani_exigir_papel(new.org_id, array['ADMIN', 'FINANCEIRO'], 'importar arquivos');
    if mani_periodo_fechado(new.org_id, new.competencia) then
      raise exception 'O período % está fechado. Reabra o período para importar.', to_char(new.competencia, 'MM/YYYY');
    end if;
    return new;
  end if;
  return new;
end $$;

create or replace function mani_tg_lote_evento() returns trigger language plpgsql security definer set search_path = public as $$
declare v_nome text;
begin
  select nome_arquivo into v_nome from mani_arquivos where id = new.arquivo_id;
  perform mani_evento(new.org_id, 'IMPORTACAO', new.competencia, 'lote', new.id::text, new.fonte,
    null, new.fonte || ' v' || new.versao || ' — ' || coalesce(v_nome, ''), null,
    jsonb_build_object('total', new.total_linhas, 'invalidas', new.linhas_invalidas, 'status', new.status));
  return new;
end $$;

drop trigger if exists tg_mani_lote_antes on mani_lotes;
create trigger tg_mani_lote_antes before insert on mani_lotes for each row execute function mani_tg_lote();
drop trigger if exists tg_mani_lote_evento on mani_lotes;
create trigger tg_mani_lote_evento after insert on mani_lotes for each row execute function mani_tg_lote_evento();

-- Processamento: nunca em período fechado; gera evento.
create or replace function mani_tg_execucao() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if mani_periodo_fechado(new.org_id, new.competencia) then
    raise exception 'O período % está fechado. Reabra o período para reprocessar.', to_char(new.competencia, 'MM/YYYY');
  end if;
  return new;
end $$;

create or replace function mani_tg_execucao_evento() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform mani_evento(new.org_id, 'PROCESSAMENTO', new.competencia, 'execucao', new.id::text, null, null,
    (new.contagens->>'CONCILIADO') || ' conciliadas de ' || new.total, new.motivo,
    jsonb_build_object('contagens', new.contagens, 'motor', new.motor_versao));
  return new;
end $$;

drop trigger if exists tg_mani_exec_antes on mani_conciliacao_execucoes;
create trigger tg_mani_exec_antes before insert on mani_conciliacao_execucoes for each row execute function mani_tg_execucao();
drop trigger if exists tg_mani_exec_evento on mani_conciliacao_execucoes;
create trigger tg_mani_exec_evento after insert on mani_conciliacao_execucoes for each row execute function mani_tg_execucao_evento();

-- Pedidos (vínculos): cadastro e alteração de protocolo/venda.
create or replace function mani_tg_pedido_evento() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform mani_evento(new.org_id, 'PEDIDO_CADASTRADO', date_trunc('month', coalesce(new.data_pedido, now()))::date,
      'pedido', new.id::text, coalesce(new.protocolo_site, new.numero_venda), null,
      new.canal || ' protocolo ' || coalesce(new.protocolo_site, '—') || ' venda ' || coalesce(new.numero_venda, '—'), null);
  elsif old.numero_venda is distinct from new.numero_venda or old.protocolo_site is distinct from new.protocolo_site
        or old.filial is distinct from new.filial then
    perform mani_evento(new.org_id, 'VINCULO_ALTERADO', date_trunc('month', coalesce(new.data_pedido, now()))::date,
      'pedido', new.id::text, coalesce(new.protocolo_site, new.numero_venda),
      'protocolo ' || coalesce(old.protocolo_site, '—') || ' venda ' || coalesce(old.numero_venda, '—') || ' filial ' || coalesce(old.filial, '—'),
      'protocolo ' || coalesce(new.protocolo_site, '—') || ' venda ' || coalesce(new.numero_venda, '—') || ' filial ' || coalesce(new.filial, '—'), null);
  end if;
  return new;
end $$;

drop trigger if exists tg_mani_pedido_evento on mani_pedidos;
create trigger tg_mani_pedido_evento after insert or update on mani_pedidos for each row execute function mani_tg_pedido_evento();

-- Regras: evento com antes/depois.
create or replace function mani_tg_config_evento() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform mani_evento(new.org_id, 'REGRAS_ALTERADAS', null, 'config', new.org_id::text, null,
    case when tg_op = 'UPDATE' then old.config::text end, new.config::text, null);
  return new;
end $$;

drop trigger if exists tg_mani_config_evento on mani_config;
create trigger tg_mani_config_evento after insert or update on mani_config for each row execute function mani_tg_config_evento();

-- Regras: só Administrador (substitui a policy da 0002).
drop policy if exists "mani_config: insere" on mani_config;
create policy "mani_config: insere" on mani_config for insert with check (mani_papel(org_id) = 'ADMIN');
drop policy if exists "mani_config: atualiza" on mani_config;
create policy "mani_config: atualiza" on mani_config for update using (mani_papel(org_id) = 'ADMIN') with check (mani_papel(org_id) = 'ADMIN');

-- ---------------------------------------------------------------------
-- 4. RESULTADOS: avisos e data de referência (motor v2)
-- ---------------------------------------------------------------------
alter table mani_conciliacao_resultados add column if not exists avisos text[] not null default '{}';
alter table mani_conciliacao_resultados add column if not exists data_referencia date;

-- ---------------------------------------------------------------------
-- 5. PENDÊNCIAS — persistentes entre reprocessamentos
-- ---------------------------------------------------------------------
create table if not exists mani_pendencias (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references organizations(id) on delete cascade,
  competencia            date not null,
  chave                  text not null,
  categoria              text not null,           -- status da conciliação que gerou a pendência
  erro_operacional       text,
  situacao               text not null default 'ABERTA'
                         check (situacao in ('ABERTA', 'EM_ANALISE', 'BAIXADA', 'RESOLVIDA')),
  resultado_id           uuid references mani_conciliacao_resultados(id),
  venda                  text,
  protocolo              text,
  origem                 text,
  filial                 text,
  valor_centavos         bigint,                  -- valor envolvido (diferença, ou o valor do lado que sobrou)
  motivo                 text,
  aberta_em              timestamptz not null default now(),
  atualizada_em          timestamptz not null default now(),
  responsavel            text,
  proxima_acao           text,
  resolvida_em           timestamptz,
  resolucao_tipo         text,                    -- AUTOMATICA ou um dos tipos de baixa
  resolucao_motivo       text,
  resolucao_justificativa text,
  resolvida_por          uuid,
  unique (org_id, competencia, chave)
);
create index if not exists ix_mani_pend_sit on mani_pendencias (org_id, competencia, situacao);

create table if not exists mani_pendencia_tratativas (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references organizations(id) on delete cascade,
  pendencia_id uuid not null references mani_pendencias(id) on delete cascade,
  criado_em    timestamptz not null default now(),
  usuario      uuid default auth.uid(),
  usuario_email text,
  justificativa text,
  responsavel  text,
  evidencia    text,
  proxima_acao text,
  observacoes  text
);
create index if not exists ix_mani_trat_pend on mani_pendencia_tratativas (pendencia_id, criado_em);

-- Sincroniza as pendências com a execução vigente (chamada pela função de registro).
create or replace function mani_sincronizar_pendencias(p_execucao uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_org uuid; v_comp date;
  v_abertas int := 0; v_reabertas int := 0; v_resolvidas int := 0;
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
        if p.situacao = 'RESOLVIDA' or (p.situacao = 'BAIXADA' and p.categoria <> r.status) then
          perform mani_evento(v_org, 'PENDENCIA_REABERTA', v_comp, 'pendencia', p.id::text, r.chave,
            p.situacao || ' (' || p.categoria || ')', 'ABERTA (' || r.status || ')', null,
            jsonb_build_object('automatica', true, 'motivo', case when p.situacao = 'RESOLVIDA'
              then 'Voltou a aparecer no reprocessamento.' else 'A natureza da pendência mudou: a baixa anterior não vale mais.' end));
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

  -- Pendências que deixaram de existir (conciliadas ou fora do período): resolvidas automaticamente.
  for r in
    select p.*, x.status as status_novo
      from mani_pendencias p
      left join mani_conciliacao_resultados x on x.execucao_id = p_execucao and x.chave = p.chave
     where p.org_id = v_org and p.competencia = v_comp and p.situacao <> 'RESOLVIDA'
       and (x.id is null or x.status in ('CONCILIADO', 'AGUARDANDO_ARQUIVO'))
  loop
    update mani_pendencias set situacao = 'RESOLVIDA', resolvida_em = now(), atualizada_em = now(),
           resolucao_tipo = case when r.situacao = 'BAIXADA' then r.resolucao_tipo else 'AUTOMATICA' end,
           resolucao_motivo = coalesce(r.resolucao_motivo, case
             when r.status_novo = 'CONCILIADO' then 'Conciliada no reprocessamento.'
             when r.status_novo = 'AGUARDANDO_ARQUIVO' then 'Passou a aguardar arquivo de outro período.'
             else 'Registro passou a fazer parte de outro resultado.' end)
     where id = r.id;
    v_resolvidas := v_resolvidas + 1;
    perform mani_evento(v_org, 'PENDENCIA_RESOLVIDA', v_comp, 'pendencia', r.id::text, r.chave,
      r.situacao || ' (' || r.categoria || ')', coalesce(r.status_novo, 'fora do resultado'), null,
      jsonb_build_object('automatica', true));
  end loop;

  return jsonb_build_object('abertas', v_abertas, 'reabertas', v_reabertas, 'resolvidas', v_resolvidas);
end $$;

-- Tipos de baixa permitidos por categoria (nunca muda o resultado da conciliação).
create or replace function mani_baixa_permitida(p_categoria text, p_tipo text)
returns boolean language sql immutable as $$
  select case p_tipo
    when 'CORRECAO_VINCULO'        then p_categoria in ('PENDENTE_VINCULO_SAAS', 'CONFLITO_VINCULO', 'PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX')
    when 'CORRECAO_ORIGEM'         then p_categoria in ('PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA', 'DUPLICIDADE_POTENCIAL')
    when 'DIVERGENCIA_JUSTIFICADA' then p_categoria in ('DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA')
    when 'REGISTRO_CANCELADO'      then p_categoria in ('LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR')
    when 'DUPLICIDADE_CONFIRMADA'  then p_categoria in ('DUPLICIDADE_POTENCIAL')
    when 'EXCECAO_APROVADA'        then true
    else false end;
$$;

create or replace function mani_baixar_pendencia(p_id uuid, p_tipo text, p_motivo text, p_justificativa text)
returns void language plpgsql security definer set search_path = public as $$
declare p mani_pendencias%rowtype; v_papel text;
begin
  select * into p from mani_pendencias where id = p_id for update;
  if not found or p.org_id not in (select auth_org_ids()) then raise exception 'Pendência não encontrada.'; end if;
  v_papel := mani_exigir_papel(p.org_id, array['ADMIN', 'FINANCEIRO'], 'dar baixa em pendência');
  if p_tipo = 'EXCECAO_APROVADA' and v_papel <> 'ADMIN' then raise exception 'Exceção aprovada exige papel Administrador.'; end if;
  if mani_periodo_fechado(p.org_id, p.competencia) then raise exception 'Período fechado: reabra para dar baixa.'; end if;
  if p.situacao not in ('ABERTA', 'EM_ANALISE') then raise exception 'Só pendências abertas ou em análise podem receber baixa (situação atual: %).', p.situacao; end if;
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

create or replace function mani_reabrir_pendencia(p_id uuid, p_justificativa text)
returns void language plpgsql security definer set search_path = public as $$
declare p mani_pendencias%rowtype;
begin
  select * into p from mani_pendencias where id = p_id for update;
  if not found or p.org_id not in (select auth_org_ids()) then raise exception 'Pendência não encontrada.'; end if;
  perform mani_exigir_papel(p.org_id, array['ADMIN', 'FINANCEIRO'], 'reabrir pendência');
  if mani_periodo_fechado(p.org_id, p.competencia) then raise exception 'Período fechado: reabra o período primeiro.'; end if;
  if p.situacao <> 'BAIXADA' then raise exception 'Só pendências com baixa manual podem ser reabertas.'; end if;
  if length(coalesce(btrim(p_justificativa), '')) < 15 then raise exception 'Justificativa obrigatória (mínimo 15 caracteres).'; end if;
  update mani_pendencias set situacao = 'ABERTA', resolucao_tipo = null, resolucao_motivo = null, resolucao_justificativa = null,
         resolvida_por = null, resolvida_em = null, atualizada_em = now() where id = p_id;
  perform mani_evento(p.org_id, 'PENDENCIA_REABERTA', p.competencia, 'pendencia', p.id::text, p.chave,
    'BAIXADA — ' || p.resolucao_tipo, 'ABERTA', btrim(p_justificativa), jsonb_build_object('automatica', false));
end $$;

create or replace function mani_registrar_tratativa(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v mani_pendencias%rowtype;
begin
  select * into v from mani_pendencias where id = p_id for update;
  if not found or v.org_id not in (select auth_org_ids()) then raise exception 'Pendência não encontrada.'; end if;
  perform mani_exigir_papel(v.org_id, array['ADMIN', 'FINANCEIRO', 'GERENTE'], 'registrar tratativa');
  if coalesce(btrim(p->>'justificativa'), '') = '' and coalesce(btrim(p->>'observacoes'), '') = '' then
    raise exception 'Informe a justificativa ou uma observação.';
  end if;
  insert into mani_pendencia_tratativas (org_id, pendencia_id, justificativa, responsavel, evidencia, proxima_acao, observacoes, usuario_email)
  values (v.org_id, p_id, nullif(btrim(p->>'justificativa'), ''), nullif(btrim(p->>'responsavel'), ''), nullif(btrim(p->>'evidencia'), ''),
          nullif(btrim(p->>'proxima_acao'), ''), nullif(btrim(p->>'observacoes'), ''),
          nullif(current_setting('request.jwt.claims', true), '')::json->>'email');
  update mani_pendencias set
    situacao = case when situacao = 'ABERTA' then 'EM_ANALISE' else situacao end,
    responsavel = coalesce(nullif(btrim(p->>'responsavel'), ''), responsavel),
    proxima_acao = coalesce(nullif(btrim(p->>'proxima_acao'), ''), proxima_acao),
    atualizada_em = now()
  where id = p_id;
  perform mani_evento(v.org_id, 'TRATATIVA', v.competencia, 'pendencia', v.id::text, v.chave, v.situacao,
    case when v.situacao = 'ABERTA' then 'EM_ANALISE' else v.situacao end,
    coalesce(nullif(btrim(p->>'justificativa'), ''), btrim(p->>'observacoes')), p);
end $$;

-- ---------------------------------------------------------------------
-- 6. REGISTRAR CONCILIAÇÃO (substitui a da 0002: avisos, data, pendências)
-- ---------------------------------------------------------------------
create or replace function mani_registrar_conciliacao(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org   uuid := (p->>'org_id')::uuid;
  v_comp  date := (p->>'competencia')::date;
  v_ant   mani_conciliacao_execucoes%rowtype;
  v_id    uuid;
  v_mud   integer := 0;
  v_pend  jsonb;
begin
  if v_org is null or v_org not in (select auth_org_ids()) then
    raise exception 'Empresa inválida para este usuário.';
  end if;

  perform pg_advisory_xact_lock(hashtext('mani_conc' || v_org::text || v_comp::text));

  select * into v_ant from mani_conciliacao_execucoes
   where org_id = v_org and competencia = v_comp and vigente;

  if found and v_ant.impressao = p->>'impressao' then
    return jsonb_build_object('sem_mudanca', true, 'execucao_id', v_ant.id);
  end if;

  if mani_periodo_fechado(v_org, v_comp) then
    raise exception 'O período % está fechado. Reabra o período para reprocessar.', to_char(v_comp, 'MM/YYYY');
  end if;

  if found then
    update mani_conciliacao_execucoes set vigente = false where id = v_ant.id;
  end if;

  insert into mani_conciliacao_execucoes (org_id, competencia, vigente, motivo, impressao, motor_versao, config, lotes, contagens, total)
  values (v_org, v_comp, true, coalesce(p->>'motivo', 'Manual'), p->>'impressao', p->>'motor_versao',
          p->'config', coalesce(p->'lotes', '[]'::jsonb), coalesce(p->'contagens', '{}'::jsonb),
          jsonb_array_length(p->'resultados'))
  returning id into v_id;

  insert into mani_conciliacao_resultados (
    org_id, execucao_id, chave, status, etapa, origem, erro_operacional, protocolo, chave_comparacao,
    venda, filial, cliente, valor_linx_centavos, valor_floracell_centavos, diferenca_centavos,
    competencia_linx, competencia_floracell, linx_ids, floracell_ids, pedido_ids, motivos,
    observacoes, campos_divergentes, sugestoes, avisos, data_referencia)
  select v_org, v_id, r.chave, r.status, r.etapa, r.origem, r.erro_operacional, r.protocolo, r.chave_comparacao,
         r.venda, r.filial, r.cliente, r.valor_linx_centavos, r.valor_floracell_centavos, r.diferenca_centavos,
         r.competencia_linx, r.competencia_floracell, coalesce(r.linx_ids, '{}'), coalesce(r.floracell_ids, '{}'),
         coalesce(r.pedido_ids, '{}'), coalesce(r.motivos, '{}'), coalesce(r.observacoes, '{}'),
         coalesce(r.campos_divergentes, '{}'), coalesce(r.sugestoes, '[]'::jsonb), coalesce(r.avisos, '{}'), r.data_referencia
    from jsonb_to_recordset(p->'resultados') as r(
      chave text, status text, etapa text, origem text, erro_operacional text, protocolo text,
      chave_comparacao text, venda text, filial text, cliente text, valor_linx_centavos bigint,
      valor_floracell_centavos bigint, diferenca_centavos bigint, competencia_linx date,
      competencia_floracell date, linx_ids uuid[], floracell_ids uuid[], pedido_ids uuid[],
      motivos text[], observacoes text[], campos_divergentes text[], sugestoes jsonb, avisos text[], data_referencia date);

  if v_ant.id is not null then
    insert into mani_conciliacao_mudancas (org_id, execucao_id, execucao_anterior_id, chave, status_anterior, status_novo, motivo)
    select v_org, v_id, v_ant.id, coalesce(n.chave, a.chave), a.status, n.status,
           case
             when a.chave is null then 'Novo resultado: ' || coalesce(n.motivos[1], n.status)
             when n.chave is null then 'Registro passou a fazer parte de outro resultado ou saiu do período.'
             else coalesce(n.motivos[1], n.status)
           end
      from (select * from mani_conciliacao_resultados where execucao_id = v_id) n
      full join (select * from mani_conciliacao_resultados where execucao_id = v_ant.id) a on a.chave = n.chave
     where a.chave is null or n.chave is null or a.status is distinct from n.status;
    get diagnostics v_mud = row_count;
    update mani_conciliacao_execucoes set mudancas = v_mud where id = v_id;
  end if;

  v_pend := mani_sincronizar_pendencias(v_id);

  return jsonb_build_object('sem_mudanca', false, 'execucao_id', v_id, 'mudancas', v_mud,
                            'anterior', v_ant.id, 'pendencias', v_pend);
end $$;

-- ---------------------------------------------------------------------
-- 7. FECHAMENTO DO PERÍODO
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
    'pendencias_abertas', (select count(*) from mani_pendencias where org_id = p_org and competencia = p_comp and situacao in ('ABERTA', 'EM_ANALISE')),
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

create or replace function mani_reabrir_periodo(p_org uuid, p_comp date, p_justificativa text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_versao int;
begin
  perform mani_exigir_papel(p_org, array['ADMIN'], 'reabrir o período');
  if length(coalesce(btrim(p_justificativa), '')) < 15 then raise exception 'Justificativa obrigatória (mínimo 15 caracteres).'; end if;
  select id, versao into v_id, v_versao from mani_fechamentos where org_id = p_org and competencia = p_comp and situacao = 'FECHADO' for update;
  if v_id is null then raise exception 'Período não está fechado.'; end if;
  update mani_fechamentos set situacao = 'REABERTO', reaberto_em = now(), reaberto_por = auth.uid(), motivo_reabertura = btrim(p_justificativa)
   where id = v_id;
  perform mani_evento(p_org, 'REABERTURA_PERIODO', p_comp, 'fechamento', v_id::text, null, 'FECHADO v' || v_versao, 'REABERTO',
    btrim(p_justificativa));
end $$;

-- ---------------------------------------------------------------------
-- 8. RLS — leitura por empresa; escrita só pelas funções acima
-- ---------------------------------------------------------------------
alter table mani_eventos              enable row level security;
alter table mani_pendencias           enable row level security;
alter table mani_pendencia_tratativas enable row level security;
alter table mani_fechamentos          enable row level security;

do $$
declare t text;
begin
  foreach t in array array['mani_eventos', 'mani_pendencias', 'mani_pendencia_tratativas', 'mani_fechamentos'] loop
    execute format('drop policy if exists "%s: leitura" on %I', t, t);
    execute format('create policy "%s: leitura" on %I for select using (org_id in (select auth_org_ids()))', t, t);
  end loop;
end $$;
-- Sem policies de INSERT/UPDATE/DELETE nessas tabelas: o padrão da RLS é negar.

-- O registro de eventos não fica exposto à API: só as funções do banco escrevem auditoria.
-- (mani_sincronizar_pendencias continua executável: é chamada por mani_registrar_conciliacao,
--  que roda com o papel do usuário, e só reaplica o resultado já gravado.)
revoke execute on function mani_evento(uuid, text, date, text, text, text, text, text, text, jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke execute on function mani_evento(uuid, text, date, text, text, text, text, text, text, jsonb) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke execute on function mani_evento(uuid, text, date, text, text, text, text, text, text, jsonb) from authenticated';
  end if;
end $$;
