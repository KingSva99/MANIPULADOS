-- =====================================================================
-- TESTE DO BANCO — Fase 3 (rodar no SQL Editor DEPOIS da migração 0003)
-- Tudo dentro de uma transação, desfeito no final (ROLLBACK).
-- Usa um usuário administrador (owner/admin) de alguma empresa.
-- =====================================================================
begin;

select set_config('teste.org', m.org_id::text, true),
       set_config('request.jwt.claims',
         json_build_object('sub', m.user_id::text, 'role', 'authenticated', 'email', 'teste-fase3@exemplo')::text, true)
  from memberships m
 where lower(m.role::text) in ('owner', 'admin', 'administrador', 'dono', 'proprietario')
 limit 1;
set local role authenticated;

do $$
declare
  v_org uuid := current_setting('teste.org')::uuid;
  v_exec jsonb; v_pid uuid; v_fid uuid; n int; v jsonb;
begin
  if mani_papel(v_org) <> 'ADMIN' then raise exception 'FALHA 0: papel = %', mani_papel(v_org); end if;

  -- Execução com uma divergência e uma duplicidade (competência fictícia 01/2001).
  v_exec := mani_registrar_conciliacao(jsonb_build_object(
    'org_id', v_org, 'competencia', '2001-01-01', 'motivo', 'Teste F3', 'impressao', 'T3', 'motor_versao', 'teste',
    'config', '{}'::jsonb, 'lotes', '[]'::jsonb, 'contagens', '{}'::jsonb,
    'resultados', jsonb_build_array(
      jsonb_build_object('chave', 'V:1', 'status', 'DIVERGENCIA_VALOR', 'etapa', 'FINANCEIRA', 'origem', 'NAO_IDENTIFICADA',
                         'venda', '1', 'valor_linx_centavos', 700, 'valor_floracell_centavos', 1000, 'diferenca_centavos', -300, 'motivos', jsonb_build_array('dif')),
      jsonb_build_object('chave', 'V:2', 'status', 'DUPLICIDADE_POTENCIAL', 'etapa', 'IDENTIFICACAO', 'origem', 'NAO_IDENTIFICADA',
                         'venda', '2', 'motivos', jsonb_build_array('dup')))));
  if (v_exec->'pendencias'->>'abertas')::int <> 2 then raise exception 'FALHA 1: %', v_exec; end if;

  -- Baixa sem justificativa: recusada.
  select id into v_pid from mani_pendencias where org_id = v_org and competencia = '2001-01-01' and chave = 'V:1';
  begin
    perform mani_baixar_pendencia(v_pid, 'DIVERGENCIA_JUSTIFICADA', 'm', '');
    raise exception 'FALHA 2: baixa sem justificativa aceita';
  exception when others then if sqlerrm not like 'Justificativa%' then raise; end if;
  end;
  perform mani_baixar_pendencia(v_pid, 'DIVERGENCIA_JUSTIFICADA', 'Desconto', 'Venda a funcionário confirmada pela loja.');
  if (select situacao from mani_pendencias where id = v_pid) <> 'BAIXADA' then raise exception 'FALHA 3'; end if;

  -- Fechamento bloqueado pela duplicidade em aberto.
  v := mani_verificar_fechamento(v_org, '2001-01-01');
  if (v->>'pode_fechar')::boolean then raise exception 'FALHA 4: fechamento deveria estar bloqueado'; end if;

  -- Auditoria registrada e imutável.
  select count(*) into n from mani_eventos where org_id = v_org and competencia = '2001-01-01';
  if n < 4 then raise exception 'FALHA 5: eventos = %', n; end if;
  update mani_eventos set justificativa = 'x' where org_id = v_org and competencia = '2001-01-01';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA 6: evento alterado'; end if;
  begin
    perform mani_evento(v_org, 'FALSO', null, null, null, null, null, null, null);
    raise exception 'FALHA 7: mani_evento executável pela API';
  exception when insufficient_privilege then null;
  end;

  raise notice 'OK';
end $$;

select 'OK — testes da Fase 3 passaram (dados de teste desfeitos pelo rollback).' as resultado;
rollback;
