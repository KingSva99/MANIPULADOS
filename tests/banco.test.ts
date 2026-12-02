/**
 * Teste de banco com Postgres embutido (PGlite): aplica as migrações 0001 e
 * 0002 sobre cópias simplificadas das tabelas compartilhadas (organizations,
 * memberships, auth_org_ids, storage) e exercita o fluxo completo:
 * importar → conciliar → registrar → reprocessar.
 *
 * Não substitui o teste no Supabase real (supabase/testes/*.sql).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBanco as banco, ORG, q } from './util/banco.ts';
import { importar, processar, linxReg, floraReg } from './util/fluxo.ts';

test('banco: conciliar, registrar, reprocessar sem duplicar e registrar mudanças', async () => {
  const db = await banco();
  await importar(db, 'LINX', 'a', [
    linxReg(4, '3357918', 'NUMERICO', 10000),      // concilia
    linxReg(5, '#98521', 'HASH_NUMERICO', 15000),  // site: precisa da SaaS
    linxReg(6, null, 'VAZIO', 500),                // erro operacional
  ]);
  await importar(db, 'FLORACELL', 'b', [floraReg(3, '3357918', 10000), floraReg(4, '458712', 15000)]);
  await db.exec(`insert into mani_pedidos (org_id, canal, protocolo_site) values ('${ORG}', 'SITE', '98521')`);

  const e1 = await processar(db, 'Importação');
  assert.equal(e1.sem_mudanca, false);
  const c1 = await q<{ status: string; n: number }>(db, `select status, count(*)::int n from mani_conciliacao_resultados where execucao_id = $1 group by 1 order by 1`, [e1.execucao_id]);
  assert.deepEqual(Object.fromEntries(c1.map((x) => [x.status, x.n])), {
    CONCILIADO: 1, FLORACELL_SEM_LINX: 1, PENDENTE_VINCULO_SAAS: 1, PROTOCOLO_NAO_LOCALIZADO: 1,
  });

  // Reprocessar sem mudança na entrada: nada novo.
  const e2 = await processar(db, 'Manual');
  assert.equal(e2.sem_mudanca, true);
  assert.equal(e2.execucao_id, e1.execucao_id);
  assert.equal((await q<{ n: number }>(db, 'select count(*)::int n from mani_conciliacao_execucoes'))[0].n, 1);

  // Vendedor preenche o número da venda → reprocessa → pendência vira conciliado.
  await db.exec(`update mani_pedidos set numero_venda = '458712' where protocolo_site = '98521'`);
  const e3 = await processar(db, 'Pedido atualizado');
  assert.equal(e3.sem_mudanca, false);
  const c3 = await q<{ status: string; n: number }>(db, `select status, count(*)::int n from mani_conciliacao_resultados where execucao_id = $1 group by 1 order by 1`, [e3.execucao_id]);
  assert.deepEqual(Object.fromEntries(c3.map((x) => [x.status, x.n])), { CONCILIADO: 2, PROTOCOLO_NAO_LOCALIZADO: 1 });

  // Histórico preservado: duas execuções, só a última vigente; mudanças rastreadas.
  const ex = await q<{ vigente: boolean }>(db, 'select vigente from mani_conciliacao_execucoes order by criado_em');
  assert.deepEqual(ex.map((x) => x.vigente), [false, true]);
  const mud = await q<{ chave: string; status_anterior: string | null; status_novo: string | null }>(db,
    'select chave, status_anterior, status_novo from mani_conciliacao_mudancas where execucao_id = $1 order by chave', [e3.execucao_id]);
  assert.ok(mud.some((m) => m.chave === 'V:458712' && m.status_anterior === 'FLORACELL_SEM_LINX' && m.status_novo === 'CONCILIADO'));
  assert.ok(mud.some((m) => m.chave === 'L:98521' && m.status_anterior === 'PENDENTE_VINCULO_SAAS' && m.status_novo === null));
  assert.equal((await q<{ n: number }>(db, `select count(*)::int n from mani_conciliacao_resultados where execucao_id = $1`, [e1.execucao_id]))[0].n, 4,
    'resultados da execução anterior continuam guardados');

  // Resultados são imutáveis pelo app.
  await db.exec(`update mani_conciliacao_resultados set status = 'CONCILIADO'`);
  const naoMudou = await q<{ n: number }>(db, `select count(*)::int n from mani_conciliacao_resultados where execucao_id = $1 and status = 'CONCILIADO'`, [e1.execucao_id]);
  assert.equal(naoMudou[0].n, 1);

  // Outra empresa não vê nada.
  await db.exec(`reset role; select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222"}',false); set role authenticated;`);
  assert.equal((await q<{ n: number }>(db, 'select count(*)::int n from mani_conciliacao_resultados'))[0].n, 0);
  await assert.rejects(processar(db, 'x'), /Empresa inválida/);
  await db.close();
});

test('banco: regras só podem ser alteradas por quem gerencia', async () => {
  const db = await banco();
  await db.exec(`insert into mani_config (org_id, config) values ('${ORG}', '{"tolerancia_centavos": 5}')`);
  assert.equal((await q<{ n: number }>(db, 'select count(*)::int n from mani_config_historico'))[0].n, 1);
  await db.exec(`reset role; update memberships set role = 'operador' where org_id = '${ORG}'; set role authenticated;`);
  await db.exec(`update mani_config set config = '{"tolerancia_centavos": 999}'`);
  const c = await q<{ t: number }>(db, `select (config->>'tolerancia_centavos')::int t from mani_config`);
  assert.equal(c[0].t, 5, 'operador não altera as regras');
  await db.close();
});
