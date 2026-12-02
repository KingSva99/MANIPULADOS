-- =====================================================================
-- CONCILIAÇÃO DE MANIPULADOS — FASE 2 (motor de conciliação)
--
-- Aditivo, prefixo `mani_`, idempotente. Depende da 0001.
--
-- Cada processamento é uma EXECUÇÃO (por empresa e competência) com o seu
-- conjunto de resultados. A execução nova vira a vigente; as anteriores
-- ficam guardadas (histórico). O que mudou de uma para outra fica em
-- mani_conciliacao_mudancas, por chave estável.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. REGRAS (configuração do Financeiro), uma linha por empresa
-- ---------------------------------------------------------------------
create table if not exists mani_config (
  org_id         uuid primary key references organizations(id) on delete cascade,
  config         jsonb not null,
  atualizado_em  timestamptz not null default now(),
  atualizado_por uuid default auth.uid()
);

create table if not exists mani_config_historico (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  config      jsonb not null,
  alterado_em timestamptz not null default now(),
  alterado_por uuid default auth.uid()
);

create or replace function mani_config_registrar()
returns trigger language plpgsql as $$
begin
  new.atualizado_em := now();
  new.atualizado_por := auth.uid();
  insert into mani_config_historico (org_id, config) values (new.org_id, new.config);
  return new;
end $$;

drop trigger if exists tg_mani_config on mani_config;
create trigger tg_mani_config before insert or update on mani_config
  for each row execute function mani_config_registrar();

-- ---------------------------------------------------------------------
-- 2. EXECUÇÕES
-- ---------------------------------------------------------------------
create table if not exists mani_conciliacao_execucoes (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  competencia   date not null check (extract(day from competencia) = 1),
  vigente       boolean not null default true,
  motivo        text not null,                -- 'Importação Linx', 'Pedido atualizado', 'Manual'…
  impressao     text not null,                -- hash da entrada: mesma entrada = mesma impressão
  motor_versao  text not null,
  config        jsonb not null,
  lotes         jsonb not null default '[]'::jsonb,
  contagens     jsonb not null default '{}'::jsonb,
  total         integer not null default 0,
  mudancas      integer not null default 0,
  criado_em     timestamptz not null default now(),
  criado_por    uuid default auth.uid()
);

create unique index if not exists ux_mani_exec_vigente
  on mani_conciliacao_execucoes (org_id, competencia) where vigente;
create index if not exists ix_mani_exec_comp on mani_conciliacao_execucoes (org_id, competencia, criado_em desc);

-- ---------------------------------------------------------------------
-- 3. RESULTADOS (um por venda, por execução)
-- ---------------------------------------------------------------------
create table if not exists mani_conciliacao_resultados (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references organizations(id) on delete cascade,
  execucao_id              uuid not null references mani_conciliacao_execucoes(id) on delete cascade,
  chave                    text not null,
  status                   text not null check (status in (
                             'CONCILIADO', 'PENDENTE_VINCULO_SAAS', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX',
                             'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA',
                             'DUPLICIDADE_POTENCIAL', 'CONFLITO_VINCULO', 'AGUARDANDO_ARQUIVO')),
  etapa                    text not null check (etapa in ('IDENTIFICACAO', 'FINANCEIRA', 'CONCLUIDA')),
  origem                   text not null check (origem in ('SITE', 'TELEFONE', 'NAO_IDENTIFICADA')),
  erro_operacional         text,
  protocolo                text,
  chave_comparacao         text,
  venda                    text,
  filial                   text,
  cliente                  text,
  valor_linx_centavos      bigint,
  valor_floracell_centavos bigint,
  diferenca_centavos       bigint,
  competencia_linx         date,
  competencia_floracell    date,
  linx_ids                 uuid[] not null default '{}',
  floracell_ids            uuid[] not null default '{}',
  pedido_ids               uuid[] not null default '{}',
  motivos                  text[] not null default '{}',
  observacoes              text[] not null default '{}',
  campos_divergentes       text[] not null default '{}',
  sugestoes                jsonb not null default '[]'::jsonb,
  unique (execucao_id, chave)      -- nunca dois resultados para a mesma venda na mesma execução
);

create index if not exists ix_mani_res_exec_status on mani_conciliacao_resultados (execucao_id, status);
create index if not exists ix_mani_res_venda on mani_conciliacao_resultados (org_id, venda);
create index if not exists ix_mani_res_protocolo on mani_conciliacao_resultados (org_id, chave_comparacao);

-- ---------------------------------------------------------------------
-- 4. MUDANÇAS entre execuções
-- ---------------------------------------------------------------------
create table if not exists mani_conciliacao_mudancas (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  execucao_id      uuid not null references mani_conciliacao_execucoes(id) on delete cascade,
  execucao_anterior_id uuid references mani_conciliacao_execucoes(id),
  chave            text not null,
  status_anterior  text,
  status_novo      text,
  motivo           text not null
);

create index if not exists ix_mani_mud_exec on mani_conciliacao_mudancas (execucao_id);

-- ---------------------------------------------------------------------
-- 5. REGISTRAR EXECUÇÃO — uma transação.
--    Mesma impressão da vigente → não cria nada (reprocessar não duplica).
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
    observacoes, campos_divergentes, sugestoes)
  select v_org, v_id, r.chave, r.status, r.etapa, r.origem, r.erro_operacional, r.protocolo, r.chave_comparacao,
         r.venda, r.filial, r.cliente, r.valor_linx_centavos, r.valor_floracell_centavos, r.diferenca_centavos,
         r.competencia_linx, r.competencia_floracell, coalesce(r.linx_ids, '{}'), coalesce(r.floracell_ids, '{}'),
         coalesce(r.pedido_ids, '{}'), coalesce(r.motivos, '{}'), coalesce(r.observacoes, '{}'),
         coalesce(r.campos_divergentes, '{}'), coalesce(r.sugestoes, '[]'::jsonb)
    from jsonb_to_recordset(p->'resultados') as r(
      chave text, status text, etapa text, origem text, erro_operacional text, protocolo text,
      chave_comparacao text, venda text, filial text, cliente text, valor_linx_centavos bigint,
      valor_floracell_centavos bigint, diferenca_centavos bigint, competencia_linx date,
      competencia_floracell date, linx_ids uuid[], floracell_ids uuid[], pedido_ids uuid[],
      motivos text[], observacoes text[], campos_divergentes text[], sugestoes jsonb);

  -- O que mudou em relação à execução anterior (novo, mudou de status, saiu).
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

  return jsonb_build_object('sem_mudanca', false, 'execucao_id', v_id, 'mudancas', v_mud,
                            'anterior', v_ant.id);
end $$;

-- ---------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------
alter table mani_config                 enable row level security;
alter table mani_config_historico       enable row level security;
alter table mani_conciliacao_execucoes  enable row level security;
alter table mani_conciliacao_resultados enable row level security;
alter table mani_conciliacao_mudancas   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['mani_config', 'mani_config_historico', 'mani_conciliacao_execucoes',
                           'mani_conciliacao_resultados', 'mani_conciliacao_mudancas'] loop
    execute format('drop policy if exists "%s: leitura" on %I', t, t);
    execute format('create policy "%s: leitura" on %I for select using (org_id in (select auth_org_ids()))', t, t);
  end loop;
  foreach t in array array['mani_config_historico', 'mani_conciliacao_execucoes',
                           'mani_conciliacao_resultados', 'mani_conciliacao_mudancas'] loop
    execute format('drop policy if exists "%s: insere" on %I', t, t);
    execute format('create policy "%s: insere" on %I for insert with check (org_id in (select auth_org_ids()))', t, t);
  end loop;
end $$;

-- Execução: só a troca de "vigente" (feita pela função). Resultados e mudanças são imutáveis.
drop policy if exists "mani_conciliacao_execucoes: atualiza" on mani_conciliacao_execucoes;
create policy "mani_conciliacao_execucoes: atualiza" on mani_conciliacao_execucoes
  for update using (org_id in (select auth_org_ids())) with check (org_id in (select auth_org_ids()));

-- Regras: só quem gerencia a empresa altera (mesmos papéis do app).
drop policy if exists "mani_config: insere" on mani_config;
create policy "mani_config: insere" on mani_config for insert with check (
  exists (select 1 from memberships m where m.user_id = auth.uid() and m.org_id = mani_config.org_id
          and lower(m.role::text) in ('owner', 'admin', 'administrador', 'gestor', 'dono', 'proprietario')));

drop policy if exists "mani_config: atualiza" on mani_config;
create policy "mani_config: atualiza" on mani_config for update
  using (exists (select 1 from memberships m where m.user_id = auth.uid() and m.org_id = mani_config.org_id
                 and lower(m.role::text) in ('owner', 'admin', 'administrador', 'gestor', 'dono', 'proprietario')))
  with check (org_id in (select auth_org_ids()));
