-- =====================================================================
-- TESTE DO BANCO — 0004 (rodar no SQL Editor DEPOIS da migração 0004)
-- Tudo dentro de uma transação, desfeito no final (ROLLBACK).
-- =====================================================================
begin;

select set_config('teste.org', m.org_id::text, true),
       set_config('request.jwt.claims',
         json_build_object('sub', m.user_id::text, 'role', 'authenticated', 'email', 'teste-0004@exemplo')::text, true)
  from memberships m
 where lower(m.role::text) in ('owner', 'admin', 'administrador', 'dono', 'proprietario')
 limit 1;
set local role authenticated;

do $$
declare
  v_org uuid := current_setting('teste.org')::uuid;
  base jsonb; v jsonb; n int;
begin
  base := jsonb_build_object('org_id', v_org, 'competencia', '2001-02-01', 'motivo', 'Teste 0004', 'motor_versao', 'teste',
    'config', '{}'::jsonb, 'lotes', '[]'::jsonb, 'contagens', '{}'::jsonb);

  -- Registro inválido é aceito como resultado e vira pendência.
  perform mani_registrar_conciliacao(base || jsonb_build_object('impressao', 'A', 'resultados', jsonb_build_array(
    jsonb_build_object('chave', 'INV:L:1:linha5', 'status', 'REGISTRO_INVALIDO', 'etapa', 'IDENTIFICACAO', 'origem', 'NAO_IDENTIFICADA',
                       'motivos', jsonb_build_array('Linha 5 com dado inválido')))));
  select count(*) into n from mani_pendencias where org_id = v_org and competencia = '2001-02-01' and categoria = 'REGISTRO_INVALIDO';
  if n <> 1 then raise exception 'FALHA 1: pendência de registro inválido = %', n; end if;

  -- Baixa de registro inválido como "registro cancelado" é permitida.
  if not mani_baixa_permitida('REGISTRO_INVALIDO', 'REGISTRO_CANCELADO') then raise exception 'FALHA 2'; end if;

  -- A situação A_CONFIRMAR existe e bloqueia o fechamento.
  update mani_pendencias set situacao = 'A_CONFIRMAR' where org_id = v_org and competencia = '2001-02-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA 3: pendência alterada direto pelo app'; end if;

  v := mani_verificar_fechamento(v_org, '2001-02-01');
  if not exists (select 1 from jsonb_array_elements(v->'itens') e where e->>'item' like 'Registros que sumiram%') then
    raise exception 'FALHA 4: item "Registros que sumiram" ausente no checklist';
  end if;

  raise notice 'OK';
end $$;

select 'OK — testes da 0004 passaram (dados de teste desfeitos pelo rollback).' as resultado;
rollback;
