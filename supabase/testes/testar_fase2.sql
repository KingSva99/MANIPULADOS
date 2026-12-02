-- =====================================================================
-- TESTE DO BANCO — Fase 2 (rodar no SQL Editor DEPOIS da migração 0002)
-- Tudo dentro de uma transação, desfeito no final (ROLLBACK).
-- =====================================================================
begin;

select set_config('teste.org', m.org_id::text, true),
       set_config('request.jwt.claims',
         json_build_object('sub', m.user_id::text, 'role', 'authenticated')::text, true)
  from memberships m
 order by (lower(m.role::text) in ('owner', 'admin', 'administrador', 'dono', 'proprietario', 'financeiro')) desc
 limit 1;
set local role authenticated;

do $$
declare
  v_org uuid := current_setting('teste.org')::uuid;
  base jsonb;
  r1 jsonb; r2 jsonb; r3 jsonb;
  n int;
begin
  base := jsonb_build_object(
    'org_id', v_org, 'competencia', '2001-01-01', 'motivo', 'Teste', 'impressao', 'A',
    'motor_versao', 'teste', 'config', '{}'::jsonb, 'lotes', '[]'::jsonb, 'contagens', '{}'::jsonb,
    'resultados', jsonb_build_array(
      jsonb_build_object('chave', 'V:1', 'status', 'FLORACELL_SEM_LINX', 'etapa', 'IDENTIFICACAO', 'origem', 'NAO_IDENTIFICADA',
                         'venda', '0001', 'motivos', jsonb_build_array('teste')),
      jsonb_build_object('chave', 'L:2', 'status', 'PENDENTE_VINCULO_SAAS', 'etapa', 'IDENTIFICACAO', 'origem', 'SITE',
                         'motivos', jsonb_build_array('teste'))));

  r1 := mani_registrar_conciliacao(base);
  if (r1->>'sem_mudanca')::boolean then raise exception 'FALHA 1: %', r1; end if;

  -- Mesma impressão: não cria nada.
  r2 := mani_registrar_conciliacao(base);
  if not (r2->>'sem_mudanca')::boolean or r2->>'execucao_id' <> r1->>'execucao_id' then raise exception 'FALHA 2: %', r2; end if;

  -- Entrada nova: execução nova, anterior preservada, mudanças registradas.
  r3 := mani_registrar_conciliacao(jsonb_set(jsonb_set(base, '{impressao}', '"B"'),
          '{resultados}', jsonb_build_array(jsonb_build_object('chave', 'V:1', 'status', 'CONCILIADO',
            'etapa', 'CONCLUIDA', 'origem', 'SITE', 'venda', '0001', 'motivos', jsonb_build_array('ok')))));
  if (r3->>'mudancas')::int <> 2 then raise exception 'FALHA 3: mudanças = %', r3->>'mudancas'; end if;
  select count(*) into n from mani_conciliacao_execucoes where org_id = v_org and competencia = '2001-01-01';
  if n <> 2 then raise exception 'FALHA 3b: execuções = %', n; end if;
  select count(*) into n from mani_conciliacao_execucoes where org_id = v_org and competencia = '2001-01-01' and vigente;
  if n <> 1 then raise exception 'FALHA 3c: vigentes = %', n; end if;
  select count(*) into n from mani_conciliacao_resultados where execucao_id = (r1->>'execucao_id')::uuid;
  if n <> 2 then raise exception 'FALHA 3d: histórico perdido'; end if;
  if not exists (select 1 from mani_conciliacao_resultados where venda = '0001' and execucao_id = (r3->>'execucao_id')::uuid) then
    raise exception 'FALHA 3e: zero à esquerda perdido';
  end if;

  -- Resultados imutáveis.
  update mani_conciliacao_resultados set status = 'CONCILIADO' where execucao_id = (r1->>'execucao_id')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA 4: resultado alterado'; end if;

  raise notice 'OK';
end $$;

select 'OK — testes da Fase 2 passaram (dados de teste desfeitos pelo rollback).' as resultado;
rollback;
