-- =====================================================================
-- CONCILIAÇÃO DE MANIPULADOS — FASE 1 (estrutura e importação)
--
-- Mesmo projeto Supabase da conciliação de cartão e da Central de Boletos.
-- Reaproveita, sem alterar:
--   organizations      — as empresas
--   memberships        — quem pertence a qual empresa, com papel
--   auth_org_ids()     — os org_ids do usuário autenticado (para a RLS)
--
-- Tudo aqui é ADITIVO e tem prefixo `mani_`. Nenhuma tabela, função ou
-- policy de outro módulo é tocada. Pode ser rodado mais de uma vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PEDIDOS DA SAAS INTERNA
--    Site: tem protocolo do site; o número da venda chega depois.
--    Telefone: não tem protocolo; o identificador é o número da venda.
-- ---------------------------------------------------------------------
create table if not exists mani_pedidos (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,

  canal          text not null check (canal in ('SITE', 'TELEFONE')),
  protocolo_site text,           -- texto: preserva zeros, letras e sufixos
  numero_venda   text,           -- preenchido pelo vendedor (site) ou desde o início (telefone)
  filial         text,
  cliente        text,
  data_pedido    date,
  valor_centavos bigint check (valor_centavos is null or valor_centavos >= 0),
  observacao     text,

  criado_em      timestamptz not null default now(),
  criado_por     uuid default auth.uid(),
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),

  constraint mani_pedidos_site_tem_protocolo
    check (canal <> 'SITE' or nullif(btrim(protocolo_site), '') is not null),
  constraint mani_pedidos_telefone_tem_venda
    check (canal <> 'TELEFONE' or nullif(btrim(numero_venda), '') is not null),
  constraint mani_pedidos_telefone_sem_protocolo
    check (canal <> 'TELEFONE' or protocolo_site is null)
);

-- Não duplicar: o mesmo protocolo do site uma vez só por empresa;
-- o mesmo número de venda uma vez só por filial.
create unique index if not exists ux_mani_pedidos_protocolo
  on mani_pedidos (org_id, upper(btrim(protocolo_site)))
  where protocolo_site is not null;

create unique index if not exists ux_mani_pedidos_venda
  on mani_pedidos (org_id, coalesce(filial, ''), upper(btrim(numero_venda)))
  where numero_venda is not null;

create index if not exists ix_mani_pedidos_data on mani_pedidos (org_id, data_pedido desc);

create or replace function mani_tocar_atualizacao()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  return new;
end $$;

drop trigger if exists tg_mani_pedidos_atualizacao on mani_pedidos;
create trigger tg_mani_pedidos_atualizacao
  before update on mani_pedidos
  for each row execute function mani_tocar_atualizacao();

-- ---------------------------------------------------------------------
-- 2. ARQUIVOS IMPORTADOS — a prova do que chegou. Nunca muda.
--    O binário original fica no Storage (bucket `manipulados-arquivos`),
--    no caminho <org_id>/<fonte>/<sha256>.<ext>. Aqui ficam os metadados.
-- ---------------------------------------------------------------------
create table if not exists mani_arquivos (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  fonte         text not null check (fonte in ('LINX', 'FLORACELL')),
  nome_arquivo  text not null,
  tamanho_bytes bigint not null,
  sha256        text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  formato       text not null,            -- ex.: 'SpreadsheetML 2003 (.xls)', 'XLSX'
  storage_path  text not null,
  criado_em     timestamptz not null default now(),
  criado_por    uuid default auth.uid()
);

-- Idempotência: o mesmo arquivo (mesmo conteúdo) entra uma vez por fonte.
create unique index if not exists ux_mani_arquivos_hash on mani_arquivos (org_id, fonte, sha256);

-- ---------------------------------------------------------------------
-- 3. LOTES DE IMPORTAÇÃO — uma importação confirmada de um arquivo.
--    Versionamento: reimportar a mesma fonte/competência com OUTRO arquivo
--    cria a versão N+1 e marca a anterior como SUBSTITUIDO (nada é apagado).
-- ---------------------------------------------------------------------
create table if not exists mani_lotes (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  arquivo_id       uuid not null references mani_arquivos(id),
  fonte            text not null check (fonte in ('LINX', 'FLORACELL')),
  competencia      date not null check (extract(day from competencia) = 1),
  versao           integer not null default 1,
  layout_versao    text not null,
  aba              text,

  status           text not null default 'IMPORTADO'
                   check (status in ('IMPORTADO', 'COM_ERROS', 'SUBSTITUIDO')),
  substituido_por  uuid references mani_lotes(id),

  periodo_inicio   date,       -- declarado no cabeçalho do relatório
  periodo_fim      date,
  total_linhas     integer not null default 0,
  linhas_validas   integer not null default 0,
  linhas_invalidas integer not null default 0,
  linhas_vazias    integer not null default 0,
  possiveis_duplicidades integer not null default 0,
  metadados        jsonb not null default '{}'::jsonb,

  criado_em        timestamptz not null default now(),
  criado_por       uuid default auth.uid()
);

-- Só um lote vigente por fonte e competência.
create unique index if not exists ux_mani_lotes_vigente
  on mani_lotes (org_id, fonte, competencia) where status <> 'SUBSTITUIDO';
create unique index if not exists ux_mani_lotes_versao
  on mani_lotes (org_id, fonte, competencia, versao);
create index if not exists ix_mani_lotes_criado on mani_lotes (org_id, criado_em desc);

-- ---------------------------------------------------------------------
-- 4. REGISTROS LINX — Relatório PROTOCOLO_PRODUTOS_MANIPULADOS
--    Sempre: valor original (como veio) + valor normalizado.
-- ---------------------------------------------------------------------
create table if not exists mani_linx_registros (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references organizations(id) on delete cascade,
  lote_id                uuid not null references mani_lotes(id) on delete cascade,
  linha_origem           integer not null,     -- linha no arquivo (1 = primeira)

  cd_emp_original        text,
  cd_emp                 text,
  protocolo_original     text,
  protocolo_normalizado  text,
  protocolo_formato      text not null,        -- VAZIO, HASH_NUMERICO, NUMERICO, ...
  protocolo_digitos      text,                 -- sequência numérica principal (auxiliar, não substitui)
  nr_ecf_original        text,
  nr_ecf                 text,
  cd_filial_original     text,
  cd_filial              text,
  qt_original            text,
  qt                     numeric(14, 4),
  valor_original         text,
  valor_centavos         bigint,

  valido                 boolean not null,
  alertas                text[] not null default '{}',
  chave_duplicidade      text,
  original               jsonb not null,

  unique (lote_id, linha_origem)
);

create index if not exists ix_mani_linx_protocolo on mani_linx_registros (org_id, protocolo_normalizado);
create index if not exists ix_mani_linx_digitos on mani_linx_registros (org_id, protocolo_digitos);
create index if not exists ix_mani_linx_ecf on mani_linx_registros (org_id, cd_filial, nr_ecf);

-- ---------------------------------------------------------------------
-- 5. REGISTROS FLORACELL — Relatório de vendas por convênio
--    Os três valores monetários ficam separados: não são equivalentes.
-- ---------------------------------------------------------------------
create table if not exists mani_floracell_registros (
  id                         uuid primary key default gen_random_uuid(),
  org_id                     uuid not null references organizations(id) on delete cascade,
  lote_id                    uuid not null references mani_lotes(id) on delete cascade,
  linha_origem               integer not null,

  vendedor                   text,
  convenio_original          text,
  convenio_normalizado       text,
  filial_convenio_original   text,     -- ex.: '001', extraído de 'Kalug 001 ...'
  filial_convenio            text,     -- ex.: '1'
  cliente_original           text,
  cliente_normalizado        text,
  venda_original             text,
  venda                      text,
  previsao_entrega_original  text,
  previsao_entrega           date,
  emissao_original           text,
  emissao                    date,
  hora_original              text,
  hora                       text,
  valor_bruto_original       text,
  valor_bruto_centavos       bigint,
  valor_liquido_original     text,
  valor_liquido_centavos     bigint,
  valor_total_liquido_original text,
  valor_total_liquido_centavos bigint,
  desconto_aplicado_original text,
  desconto_aplicado          numeric(7, 4),
  pedido_ecommerce_original  text,
  pedido_ecommerce           text,
  origem_original            text,
  origem                     text,

  valido                     boolean not null,
  alertas                    text[] not null default '{}',
  chave_duplicidade          text,
  original                   jsonb not null,

  unique (lote_id, linha_origem)
);

create index if not exists ix_mani_flora_venda on mani_floracell_registros (org_id, venda);
create index if not exists ix_mani_flora_ecom on mani_floracell_registros (org_id, pedido_ecommerce);
create index if not exists ix_mani_flora_emissao on mani_floracell_registros (org_id, emissao);

-- ---------------------------------------------------------------------
-- 6. ERROS E ALERTAS DE IMPORTAÇÃO
-- ---------------------------------------------------------------------
create table if not exists mani_import_erros (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  lote_id        uuid not null references mani_lotes(id) on delete cascade,
  linha_origem   integer,
  nivel          text not null check (nivel in ('ERRO', 'ALERTA')),
  codigo         text not null,
  coluna         text,
  valor_original text,
  mensagem       text not null
);

create index if not exists ix_mani_erros_lote on mani_import_erros (lote_id, nivel);

-- ---------------------------------------------------------------------
-- 7. CONFIRMAR IMPORTAÇÃO — uma transação só.
--    Ou entra tudo (arquivo, lote, registros, erros), ou não entra nada.
--    SECURITY INVOKER: a RLS do usuário continua valendo.
-- ---------------------------------------------------------------------
create or replace function mani_confirmar_importacao(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_org      uuid := (p->>'org_id')::uuid;
  v_fonte    text := p->>'fonte';
  v_comp     date := (p->>'competencia')::date;
  v_arq      jsonb := p->'arquivo';
  v_lote     jsonb := p->'lote';
  v_arquivo_id uuid;
  v_existente  uuid;
  v_anterior   uuid;
  v_versao     integer;
  v_lote_id    uuid;
begin
  if v_org is null or v_org not in (select auth_org_ids()) then
    raise exception 'Empresa inválida para este usuário.';
  end if;
  if v_fonte not in ('LINX', 'FLORACELL') then
    raise exception 'Fonte inválida: %', v_fonte;
  end if;

  -- Serializa importações da mesma fonte/competência (evita corrida entre abas).
  perform pg_advisory_xact_lock(hashtext(v_org::text || v_fonte || v_comp::text));

  -- Reimportação do MESMO arquivo: não cria nada, devolve o lote existente.
  select a.id into v_arquivo_id
    from mani_arquivos a
   where a.org_id = v_org and a.fonte = v_fonte and a.sha256 = v_arq->>'sha256';

  if v_arquivo_id is not null then
    select l.id into v_existente from mani_lotes l
     where l.arquivo_id = v_arquivo_id order by l.versao desc limit 1;
    return jsonb_build_object('duplicado', true, 'lote_id', v_existente, 'arquivo_id', v_arquivo_id);
  end if;

  insert into mani_arquivos (org_id, fonte, nome_arquivo, tamanho_bytes, sha256, formato, storage_path)
  values (v_org, v_fonte, v_arq->>'nome_arquivo', (v_arq->>'tamanho_bytes')::bigint,
          v_arq->>'sha256', v_arq->>'formato', v_arq->>'storage_path')
  returning id into v_arquivo_id;

  -- Versão anterior vigente desta fonte/competência (se houver) vira SUBSTITUIDO.
  select l.id into v_anterior from mani_lotes l
   where l.org_id = v_org and l.fonte = v_fonte and l.competencia = v_comp
     and l.status <> 'SUBSTITUIDO';

  select coalesce(max(l.versao), 0) + 1 into v_versao from mani_lotes l
   where l.org_id = v_org and l.fonte = v_fonte and l.competencia = v_comp;

  if v_anterior is not null then
    update mani_lotes set status = 'SUBSTITUIDO' where id = v_anterior;
  end if;

  insert into mani_lotes (
    org_id, arquivo_id, fonte, competencia, versao, layout_versao, aba, status,
    periodo_inicio, periodo_fim, total_linhas, linhas_validas, linhas_invalidas,
    linhas_vazias, possiveis_duplicidades, metadados)
  values (
    v_org, v_arquivo_id, v_fonte, v_comp, v_versao, v_lote->>'layout_versao', v_lote->>'aba',
    case when (v_lote->>'linhas_invalidas')::int > 0 then 'COM_ERROS' else 'IMPORTADO' end,
    nullif(v_lote->>'periodo_inicio', '')::date, nullif(v_lote->>'periodo_fim', '')::date,
    (v_lote->>'total_linhas')::int, (v_lote->>'linhas_validas')::int,
    (v_lote->>'linhas_invalidas')::int, (v_lote->>'linhas_vazias')::int,
    (v_lote->>'possiveis_duplicidades')::int, coalesce(v_lote->'metadados', '{}'::jsonb))
  returning id into v_lote_id;

  if v_anterior is not null then
    update mani_lotes set substituido_por = v_lote_id where id = v_anterior;
  end if;

  if v_fonte = 'LINX' then
    insert into mani_linx_registros (
      org_id, lote_id, linha_origem, cd_emp_original, cd_emp, protocolo_original,
      protocolo_normalizado, protocolo_formato, protocolo_digitos, nr_ecf_original, nr_ecf,
      cd_filial_original, cd_filial, qt_original, qt, valor_original, valor_centavos,
      valido, alertas, chave_duplicidade, original)
    select v_org, v_lote_id, r.linha_origem, r.cd_emp_original, r.cd_emp, r.protocolo_original,
           r.protocolo_normalizado, r.protocolo_formato, r.protocolo_digitos, r.nr_ecf_original,
           r.nr_ecf, r.cd_filial_original, r.cd_filial, r.qt_original, r.qt, r.valor_original,
           r.valor_centavos, r.valido, coalesce(r.alertas, '{}'), r.chave_duplicidade, r.original
      from jsonb_to_recordset(p->'registros') as r(
        linha_origem int, cd_emp_original text, cd_emp text, protocolo_original text,
        protocolo_normalizado text, protocolo_formato text, protocolo_digitos text,
        nr_ecf_original text, nr_ecf text, cd_filial_original text, cd_filial text,
        qt_original text, qt numeric, valor_original text, valor_centavos bigint,
        valido boolean, alertas text[], chave_duplicidade text, original jsonb);
  else
    insert into mani_floracell_registros (
      org_id, lote_id, linha_origem, vendedor, convenio_original, convenio_normalizado,
      filial_convenio_original, filial_convenio, cliente_original, cliente_normalizado,
      venda_original, venda, previsao_entrega_original, previsao_entrega, emissao_original,
      emissao, hora_original, hora, valor_bruto_original, valor_bruto_centavos,
      valor_liquido_original, valor_liquido_centavos, valor_total_liquido_original,
      valor_total_liquido_centavos, desconto_aplicado_original, desconto_aplicado,
      pedido_ecommerce_original, pedido_ecommerce, origem_original, origem,
      valido, alertas, chave_duplicidade, original)
    select v_org, v_lote_id, r.linha_origem, r.vendedor, r.convenio_original, r.convenio_normalizado,
           r.filial_convenio_original, r.filial_convenio, r.cliente_original, r.cliente_normalizado,
           r.venda_original, r.venda, r.previsao_entrega_original, r.previsao_entrega,
           r.emissao_original, r.emissao, r.hora_original, r.hora, r.valor_bruto_original,
           r.valor_bruto_centavos, r.valor_liquido_original, r.valor_liquido_centavos,
           r.valor_total_liquido_original, r.valor_total_liquido_centavos,
           r.desconto_aplicado_original, r.desconto_aplicado, r.pedido_ecommerce_original,
           r.pedido_ecommerce, r.origem_original, r.origem, r.valido, coalesce(r.alertas, '{}'),
           r.chave_duplicidade, r.original
      from jsonb_to_recordset(p->'registros') as r(
        linha_origem int, vendedor text, convenio_original text, convenio_normalizado text,
        filial_convenio_original text, filial_convenio text, cliente_original text,
        cliente_normalizado text, venda_original text, venda text,
        previsao_entrega_original text, previsao_entrega date, emissao_original text,
        emissao date, hora_original text, hora text, valor_bruto_original text,
        valor_bruto_centavos bigint, valor_liquido_original text, valor_liquido_centavos bigint,
        valor_total_liquido_original text, valor_total_liquido_centavos bigint,
        desconto_aplicado_original text, desconto_aplicado numeric, pedido_ecommerce_original text,
        pedido_ecommerce text, origem_original text, origem text, valido boolean,
        alertas text[], chave_duplicidade text, original jsonb);
  end if;

  insert into mani_import_erros (org_id, lote_id, linha_origem, nivel, codigo, coluna, valor_original, mensagem)
  select v_org, v_lote_id, e.linha_origem, e.nivel, e.codigo, e.coluna, e.valor_original, e.mensagem
    from jsonb_to_recordset(coalesce(p->'erros', '[]'::jsonb)) as e(
      linha_origem int, nivel text, codigo text, coluna text, valor_original text, mensagem text);

  return jsonb_build_object('duplicado', false, 'lote_id', v_lote_id, 'arquivo_id', v_arquivo_id,
                            'versao', v_versao, 'substituiu', v_anterior);
end $$;

-- ---------------------------------------------------------------------
-- 8. RLS — isolamento por organização
-- ---------------------------------------------------------------------
alter table mani_pedidos             enable row level security;
alter table mani_arquivos            enable row level security;
alter table mani_lotes               enable row level security;
alter table mani_linx_registros      enable row level security;
alter table mani_floracell_registros enable row level security;
alter table mani_import_erros        enable row level security;

do $$
declare t text;
begin
  -- Leitura e inserção em todas.
  foreach t in array array['mani_pedidos', 'mani_arquivos', 'mani_lotes',
                           'mani_linx_registros', 'mani_floracell_registros', 'mani_import_erros'] loop
    execute format('drop policy if exists "%s: leitura" on %I', t, t);
    execute format('create policy "%s: leitura" on %I for select using (org_id in (select auth_org_ids()))', t, t);
    execute format('drop policy if exists "%s: insere" on %I', t, t);
    execute format('create policy "%s: insere" on %I for insert with check (org_id in (select auth_org_ids()))', t, t);
  end loop;

  -- Atualização só onde faz sentido: pedido (vendedor completa o número da
  -- venda) e lote (status SUBSTITUIDO feito pela função de confirmação).
  -- Arquivos, registros e erros importados são imutáveis.
  foreach t in array array['mani_pedidos', 'mani_lotes'] loop
    execute format('drop policy if exists "%s: atualiza" on %I', t, t);
    execute format('create policy "%s: atualiza" on %I for update using (org_id in (select auth_org_ids())) with check (org_id in (select auth_org_ids()))', t, t);
  end loop;
end $$;

-- Ninguém apaga pelo app: não há policy de DELETE (o padrão da RLS é negar).

-- ---------------------------------------------------------------------
-- 9. STORAGE — bucket privado para os arquivos originais
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('manipulados-arquivos', 'manipulados-arquivos', false)
on conflict (id) do nothing;

drop policy if exists "manipulados-arquivos: leitura" on storage.objects;
create policy "manipulados-arquivos: leitura" on storage.objects
  for select to authenticated
  using (bucket_id = 'manipulados-arquivos'
         and (storage.foldername(name))[1] in (select o::text from auth_org_ids() o));

drop policy if exists "manipulados-arquivos: insere" on storage.objects;
create policy "manipulados-arquivos: insere" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'manipulados-arquivos'
              and (storage.foldername(name))[1] in (select o::text from auth_org_ids() o));
-- Sem UPDATE/DELETE: o original não é sobrescrito nem removido pelo app.
