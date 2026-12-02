-- =====================================================================
-- TESTE DO BANCO — Fase 1 (rodar no SQL Editor DEPOIS da migração 0001)
--
-- Roda tudo dentro de uma transação e desfaz no final (ROLLBACK):
-- não deixa nenhum dado de teste para trás.
-- Cada verificação levanta erro se falhar; se chegar ao fim, mostra "OK".
-- =====================================================================
begin;

-- Um usuário que pertence a alguma empresa (troque o limit 1 por um where para escolher).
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
  r1 jsonb; r2 jsonb; r3 jsonb;
  n int;
  base jsonb;
begin
  base := jsonb_build_object(
    'org_id', v_org, 'fonte', 'FLORACELL', 'competencia', '2026-10-01',
    'arquivo', jsonb_build_object('nome_arquivo', 'teste.xlsx', 'tamanho_bytes', 10,
      'sha256', repeat('a', 64), 'formato', 'XLSX', 'storage_path', v_org || '/floracell/teste.xlsx'),
    'lote', jsonb_build_object('layout_versao', 'floracell-vendas-convenio-v1', 'aba', 'Planilha1',
      'periodo_inicio', '2026-10-01', 'periodo_fim', '2026-10-31', 'total_linhas', 1, 'linhas_validas', 1,
      'linhas_invalidas', 0, 'linhas_vazias', 0, 'possiveis_duplicidades', 0, 'metadados', '{}'::jsonb),
    'registros', jsonb_build_array(jsonb_build_object(
      'linha_origem', 3, 'venda_original', '0003357285', 'venda', '0003357285', 'emissao', '2026-10-01',
      'valor_bruto_centavos', 10000, 'valor_liquido_centavos', 10000, 'valor_total_liquido_centavos', 5500,
      'valido', true, 'alertas', '[]'::jsonb, 'original', '{}'::jsonb)),
    'erros', '[]'::jsonb);

  -- 1. Primeira importação: versão 1.
  r1 := mani_confirmar_importacao(base);
  if (r1->>'duplicado')::boolean or (r1->>'versao')::int <> 1 then raise exception 'FALHA 1: %', r1; end if;

  -- 2. Zeros à esquerda preservados no banco.
  select count(*) into n from mani_floracell_registros where lote_id = (r1->>'lote_id')::uuid and venda = '0003357285';
  if n <> 1 then raise exception 'FALHA 2: zeros à esquerda não preservados'; end if;

  -- 3. Reimportação do MESMO arquivo: não duplica nada.
  r2 := mani_confirmar_importacao(base);
  if not (r2->>'duplicado')::boolean or r2->>'lote_id' <> r1->>'lote_id' then raise exception 'FALHA 3: %', r2; end if;
  select count(*) into n from mani_floracell_registros where lote_id = (r1->>'lote_id')::uuid;
  if n <> 1 then raise exception 'FALHA 3b: registros duplicados (%)', n; end if;

  -- 4. Arquivo diferente, mesma competência: versão 2; a 1 vira SUBSTITUIDO (não apagada).
  r3 := mani_confirmar_importacao(jsonb_set(base, '{arquivo,sha256}', to_jsonb(repeat('b', 64))));
  if (r3->>'versao')::int <> 2 then raise exception 'FALHA 4: %', r3; end if;
  if (select status from mani_lotes where id = (r1->>'lote_id')::uuid) <> 'SUBSTITUIDO' then raise exception 'FALHA 4b'; end if;
  select count(*) into n from mani_floracell_registros where lote_id = (r1->>'lote_id')::uuid;
  if n <> 1 then raise exception 'FALHA 4c: versão anterior perdeu registros'; end if;

  -- 5. Falha no meio do processamento: nada fica gravado (transação única).
  begin
    perform mani_confirmar_importacao(
      jsonb_set(jsonb_set(base, '{arquivo,sha256}', to_jsonb(repeat('c', 64))),
                '{registros,0,linha_origem}', '"não é número"'));
    raise exception 'FALHA 5: deveria ter falhado';
  exception when invalid_text_representation then null;
  end;
  if exists (select 1 from mani_arquivos where sha256 = repeat('c', 64)) then raise exception 'FALHA 5b: sobrou arquivo da importação que falhou'; end if;
  if (select count(*) from mani_lotes where org_id = v_org and fonte = 'FLORACELL' and competencia = '2026-10-01') <> 2 then
    raise exception 'FALHA 5c: sobrou lote da importação que falhou';
  end if;

  -- 6. Pedidos: site exige protocolo; telefone exige venda; sem duplicar.
  insert into mani_pedidos (org_id, canal, protocolo_site, numero_venda) values (v_org, 'SITE', '98521', null);
  update mani_pedidos set numero_venda = '458712' where org_id = v_org and protocolo_site = '98521';
  insert into mani_pedidos (org_id, canal, numero_venda, filial) values (v_org, 'TELEFONE', '0458713', '1');
  begin
    insert into mani_pedidos (org_id, canal, protocolo_site) values (v_org, 'SITE', '98521');
    raise exception 'FALHA 6: protocolo duplicado aceito';
  exception when unique_violation then null;
  end;
  begin
    insert into mani_pedidos (org_id, canal) values (v_org, 'TELEFONE');
    raise exception 'FALHA 6b: telefone sem venda aceito';
  exception when check_violation then null;
  end;
  if not exists (select 1 from mani_pedidos where numero_venda = '0458713') then raise exception 'FALHA 6c: zero à esquerda perdido'; end if;

  -- 7. Registros importados são imutáveis pelo app (sem policy de UPDATE/DELETE).
  update mani_floracell_registros set venda = 'X' where lote_id = (r1->>'lote_id')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA 7: registro importado foi alterado'; end if;
  delete from mani_lotes where id = (r1->>'lote_id')::uuid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALHA 7b: lote apagado'; end if;

  raise notice 'OK — todos os testes do banco passaram.';
end $$;

select 'OK — todos os testes do banco passaram (dados de teste desfeitos pelo rollback).' as resultado;
rollback;
