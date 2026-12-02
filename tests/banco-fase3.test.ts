/**
 * Fase 3 no banco (PGlite): pendências, baixa manual, permissões, auditoria,
 * fechamento e reabertura de período, integridade após reprocessamento.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PGlite } from '@electric-sql/pglite';
import { criarBanco, comoUsuario, ORG, q, USUARIOS } from './util/banco.ts';
import { importar, processar, linxReg, floraReg, OUT } from './util/fluxo.ts';

interface Pend { id: string; chave: string; categoria: string; situacao: string; resolucao_tipo: string | null }
const pendencias = (db: PGlite) => q<Pend>(db, 'select id, chave, categoria, situacao, resolucao_tipo from mani_pendencias order by chave');
const pend = async (db: PGlite, chave: string) => (await pendencias(db)).find((p) => p.chave === chave)!;
const eventos = (db: PGlite) => q<{ tipo: string; valor_anterior: string | null; valor_novo: string | null; justificativa: string | null; usuario_email: string | null }>(
  db, 'select tipo, valor_anterior, valor_novo, justificativa, usuario_email from mani_eventos order by criado_em, tipo');
const JUST = 'Conferido com a loja: venda a funcionário, desconto autorizado.';

/** Cenário: 1 conciliada, 1 divergência de valor, 1 duplicidade, 1 erro operacional, 1 Floracell sem Linx. */
async function cenario() {
  const db = await criarBanco();
  await importar(db, 'LINX', 'a', [
    linxReg(4, '3357918', 'NUMERICO', 10000),        // conciliada
    linxReg(5, '3357919', 'NUMERICO', 6000),         // divergência: 40% abaixo (acima do limite de desconto)
    linxReg(6, '3357920', 'NUMERICO', 5000),         // duplicidade (2 lançamentos)
    linxReg(7, '3357920', 'NUMERICO', 5000),
    linxReg(8, null, 'VAZIO', 500),                  // erro operacional
  ]);
  await importar(db, 'FLORACELL', 'b', [
    floraReg(3, '3357918', 10000), floraReg(4, '3357919', 10000), floraReg(5, '3357920', 5000), floraReg(6, '458712', 1500),
  ]);
  await processar(db, 'Importação');
  return db;
}

test('1. abertura de pendências: uma por resultado não conciliado, com evento', async () => {
  const db = await cenario();
  const ps = await pendencias(db);
  assert.deepEqual(ps.map((p) => p.categoria).sort(),
    ['DIVERGENCIA_VALOR', 'DUPLICIDADE_POTENCIAL', 'FLORACELL_SEM_LINX', 'PROTOCOLO_NAO_LOCALIZADO']);
  assert.ok(ps.every((p) => p.situacao === 'ABERTA'));
  const ev = await eventos(db);
  assert.equal(ev.filter((e) => e.tipo === 'PENDENCIA_ABERTA').length, 4);
  assert.ok(ev.some((e) => e.tipo === 'IMPORTACAO'));
  assert.ok(ev.some((e) => e.tipo === 'PROCESSAMENTO'));
  await db.close();
});

test('2/3. baixa manual: exige motivo, justificativa e tipo compatível; registra antes/depois', async () => {
  const db = await cenario();
  const div = await pend(db, 'V:3357919');
  const baixar = (tipo: string, motivo: string, just: string) =>
    q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [div.id, tipo, motivo, just]);

  await assert.rejects(baixar('DIVERGENCIA_JUSTIFICADA', 'Desconto', ''), /Justificativa obrigatória/);
  await assert.rejects(baixar('DIVERGENCIA_JUSTIFICADA', 'Desconto', 'curta'), /Justificativa obrigatória/);
  await assert.rejects(baixar('DIVERGENCIA_JUSTIFICADA', '  ', JUST), /Motivo obrigatório/);
  await assert.rejects(baixar('DUPLICIDADE_CONFIRMADA', 'x', JUST), /não se aplica/);
  await assert.rejects(baixar('ALTERAR_PARA_CONCILIADO', 'x', JUST), /não se aplica/);

  await baixar('DIVERGENCIA_JUSTIFICADA', 'Desconto de funcionário', JUST);
  const p = await pend(db, 'V:3357919');
  assert.equal(p.situacao, 'BAIXADA');
  assert.equal(p.resolucao_tipo, 'DIVERGENCIA_JUSTIFICADA');
  const e = (await eventos(db)).find((x) => x.tipo === 'BAIXA_MANUAL')!;
  assert.equal(e.valor_anterior, 'ABERTA (DIVERGENCIA_VALOR)');
  assert.equal(e.valor_novo, 'BAIXADA — DIVERGENCIA_JUSTIFICADA');
  assert.equal(e.justificativa, JUST);
  assert.equal(e.usuario_email, 'teste@exemplo.com');

  // A conciliação não muda: o resultado continua DIVERGENCIA_VALOR.
  const r = await q<{ status: string }>(db, `select r.status from mani_conciliacao_resultados r join mani_conciliacao_execucoes e on e.id = r.execucao_id where e.vigente and r.chave = 'V:3357919'`);
  assert.equal(r[0].status, 'DIVERGENCIA_VALOR');
  await assert.rejects(baixar('DIVERGENCIA_JUSTIFICADA', 'de novo', JUST), /Só pendências abertas/);
  await db.close();
});

test('4/12. permissões por perfil', async () => {
  const db = await cenario();
  const div = await pend(db, 'V:3357919');
  const baixa = () => q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [div.id, 'DIVERGENCIA_JUSTIFICADA', 'm', JUST]);
  const tratativa = () => q(db, 'select mani_registrar_tratativa($1, $2::jsonb)', [div.id, JSON.stringify({ justificativa: 'Loja vai verificar o cupom.', responsavel: 'Gerente filial 1' })]);

  await comoUsuario(db, USUARIOS.vendedor.id);
  await assert.rejects(baixa(), /Sem permissão/);
  await assert.rejects(tratativa(), /Sem permissão/);
  await assert.rejects(importar(db, 'LINX', 'c', [linxReg(4, '1234567', 'NUMERICO', 1)]), /Sem permissão para importar/);
  await db.exec(`insert into mani_pedidos (org_id, canal, numero_venda) values ('${ORG}', 'TELEFONE', '0458712')`); // vendedor cadastra venda

  await comoUsuario(db, USUARIOS.gerente.id);
  await assert.rejects(baixa(), /Sem permissão/);
  await tratativa();
  assert.equal((await pend(db, 'V:3357919')).situacao, 'EM_ANALISE');

  await comoUsuario(db, USUARIOS.financeiro.id);
  const dup = await pend(db, 'V:3357920');
  await assert.rejects(q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [dup.id, 'EXCECAO_APROVADA', 'm', JUST]), /Administrador/);
  await baixa();
  // Financeiro não altera regras.
  await db.exec(`insert into mani_config (org_id, config) values ('${ORG}', '{}') on conflict (org_id) do nothing`).catch(() => undefined);
  assert.equal((await q<{ n: number }>(db, 'select count(*)::int n from mani_config')).length, 1);
  assert.equal((await q<{ n: number }>(db, 'select count(*)::int n from mani_config'))[0].n, 0, 'financeiro não cria regras');

  await comoUsuario(db, USUARIOS.admin.id);
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [dup.id, 'EXCECAO_APROVADA', 'Aprovado pela diretoria', JUST]);
  await db.close();
});

test('5/6. reabertura de pendência e histórico imutável', async () => {
  const db = await cenario();
  const div = await pend(db, 'V:3357919');
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [div.id, 'DIVERGENCIA_JUSTIFICADA', 'Desconto', JUST]);
  await assert.rejects(q(db, 'select mani_reabrir_pendencia($1, $2)', [div.id, '']), /Justificativa/);
  await q(db, 'select mani_reabrir_pendencia($1, $2)', [div.id, 'Funcionário negou a compra; reabrir para investigar.']);
  assert.equal((await pend(db, 'V:3357919')).situacao, 'ABERTA');

  const tipos = (await eventos(db)).map((e) => e.tipo);
  for (const t of ['IMPORTACAO', 'PROCESSAMENTO', 'PENDENCIA_ABERTA', 'BAIXA_MANUAL', 'PENDENCIA_REABERTA']) assert.ok(tipos.includes(t), t);

  // Ninguém escreve auditoria pelo app.
  const n0 = (await eventos(db)).length;
  await assert.rejects(q(db, `select mani_evento('${ORG}', 'FALSO', null, null, null, null, null, null, null)`), /permission denied/);
  await db.exec(`insert into mani_eventos (org_id, tipo) values ('${ORG}', 'FALSO')`).catch(() => undefined);
  await db.exec(`update mani_eventos set justificativa = 'adulterado'`);
  await db.exec(`delete from mani_eventos`);
  const depois = await eventos(db);
  assert.equal(depois.length, n0);
  assert.ok(!depois.some((e) => e.tipo === 'FALSO' || e.justificativa === 'adulterado'));
  // Nem pendências por fora das funções.
  await db.exec(`update mani_pendencias set situacao = 'RESOLVIDA'`);
  assert.equal((await pend(db, 'V:3357919')).situacao, 'ABERTA');
  await db.close();
});

test('7. fechamento: bloqueado com pendência crítica, arquivo faltando ou processamento desatualizado', async () => {
  const db = await cenario();
  const verif = async () => (await q<{ v: { pode_fechar: boolean; itens: { item: string; ok: boolean }[] } }>(db,
    'select mani_verificar_fechamento($1, $2) v', [ORG, OUT]))[0].v;

  let v = await verif();
  assert.equal(v.pode_fechar, false);
  assert.ok(v.itens.some((i) => i.item.startsWith('Conflitos e duplicidades') && !i.ok));
  await assert.rejects(q(db, 'select mani_fechar_periodo($1, $2, $3)', [ORG, OUT, null]), /Fechamento bloqueado: Conflitos/);

  const dup = await pend(db, 'V:3357920');
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [dup.id, 'DUPLICIDADE_CONFIRMADA', 'Lançado duas vezes', 'Cupom 1006 lançado em dobro; estorno já solicitado à loja.']);
  v = await verif();
  assert.equal(v.pode_fechar, true, 'divergência e erro operacional em aberto não impedem: entram como remanescentes');

  // Pedido alterado depois do processamento → precisa reprocessar.
  await db.exec(`insert into mani_pedidos (org_id, canal, numero_venda) values ('${ORG}', 'TELEFONE', '9999990')`);
  v = await verif();
  assert.equal(v.pode_fechar, false);
  await processar(db, 'Pedido cadastrado');
  assert.equal((await verif()).pode_fechar, true);

  // Gerente não fecha.
  await comoUsuario(db, USUARIOS.gerente.id);
  await assert.rejects(q(db, 'select mani_fechar_periodo($1, $2, $3)', [ORG, OUT, null]), /Sem permissão/);
  await db.close();
});

test('8. fechar e reabrir período: fotografia preservada, operações bloqueadas enquanto fechado', async () => {
  const db = await cenario();
  const dup = await pend(db, 'V:3357920');
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [dup.id, 'DUPLICIDADE_CONFIRMADA', 'Em dobro', 'Cupom lançado em dobro; estorno solicitado à loja.']);
  await comoUsuario(db, USUARIOS.financeiro.id);
  const id1 = (await q<{ id: string }>(db, 'select mani_fechar_periodo($1, $2, $3) id', [ORG, OUT, 'Fechamento de outubro']))[0].id;

  const f = (await q<{ resumo: { contagens: Record<string, number>; registros_linx: number; registros_floracell: number; pendencias_abertas: number }; pendencias: unknown[] }>(db,
    'select resumo, pendencias from mani_fechamentos where id = $1', [id1]))[0];
  assert.equal(f.resumo.contagens.CONCILIADO, 1);
  assert.equal(f.resumo.registros_linx, 5);
  assert.equal(f.resumo.registros_floracell, 4);
  assert.equal(f.resumo.pendencias_abertas, 3);
  assert.equal(f.pendencias.length, 4);

  // Enquanto fechado: não importa, não reprocessa, não dá baixa.
  await assert.rejects(importar(db, 'LINX', 'f', [linxReg(4, '1234567', 'NUMERICO', 1)]), /fechado/);
  await db.exec(`insert into mani_pedidos (org_id, canal, numero_venda) values ('${ORG}', 'TELEFONE', '7777770')`);
  await assert.rejects(processar(db, 'x'), /fechado/);
  const div = await pend(db, 'V:3357919');
  await assert.rejects(q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [div.id, 'DIVERGENCIA_JUSTIFICADA', 'm', JUST]), /fechado/);

  // Reabrir: só Administrador, com justificativa.
  await assert.rejects(q(db, 'select mani_reabrir_periodo($1, $2, $3)', [ORG, OUT, 'Erro no arquivo da Floracell.']), /Sem permissão/);
  await comoUsuario(db, USUARIOS.admin.id);
  await assert.rejects(q(db, 'select mani_reabrir_periodo($1, $2, $3)', [ORG, OUT, 'x']), /Justificativa/);
  await q(db, 'select mani_reabrir_periodo($1, $2, $3)', [ORG, OUT, 'Floracell reenviou o relatório corrigido.']);
  await processar(db, 'Reprocessado após reabertura');
  const id2 = (await q<{ id: string }>(db, 'select mani_fechar_periodo($1, $2, $3) id', [ORG, OUT, 'Segundo fechamento']))[0].id;
  const fs = await q<{ id: string; versao: number; situacao: string; motivo_reabertura: string | null }>(db,
    'select id, versao, situacao, motivo_reabertura from mani_fechamentos order by versao');
  assert.deepEqual(fs.map((x) => [x.id, x.versao, x.situacao]), [[id1, 1, 'REABERTO'], [id2, 2, 'FECHADO']]);
  assert.equal(fs[0].motivo_reabertura, 'Floracell reenviou o relatório corrigido.');
  const tipos = (await eventos(db)).map((e) => e.tipo);
  assert.ok(tipos.filter((t) => t === 'FECHAMENTO').length === 2 && tipos.includes('REABERTURA_PERIODO'));
  await db.close();
});

test('13. integridade após reprocessamento: baixa mantida, resolução automática e reabertura automática', async () => {
  const db = await cenario();
  const div = await pend(db, 'V:3357919');
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [div.id, 'DIVERGENCIA_JUSTIFICADA', 'Desconto', JUST]);
  const erro = (await pendencias(db)).find((p) => p.categoria === 'PROTOCOLO_NAO_LOCALIZADO')!;

  // Reprocessar com entrada nova (pedido cadastrado) não desfaz a baixa nem duplica pendências.
  await db.exec(`insert into mani_pedidos (org_id, canal, numero_venda) values ('${ORG}', 'TELEFONE', '458712')`);
  await processar(db, 'Pedido cadastrado');
  const ps = await pendencias(db);
  assert.equal(ps.length, 4, 'nenhuma pendência duplicada');
  assert.equal((await pend(db, 'V:3357919')).situacao, 'BAIXADA');
  assert.equal(ps.find((p) => p.id === erro.id)!.situacao, 'ABERTA');

  // Floracell 458712 continua sem Linx; agora a loja corrige: Linx novo com o protocolo.
  await importar(db, 'LINX', 'd', [
    linxReg(4, '3357918', 'NUMERICO', 10000), linxReg(5, '3357919', 'NUMERICO', 11000),
    linxReg(6, '3357920', 'NUMERICO', 5000), linxReg(8, '458712', 'NUMERICO', 1500),
  ]);
  await processar(db, 'Importação Linx v2');
  const depois = await pendencias(db);
  assert.equal(depois.find((p) => p.chave === 'V:458712')!.situacao, 'RESOLVIDA', 'conciliada → resolvida automaticamente');
  assert.equal(depois.find((p) => p.chave === 'V:3357920')!.situacao, 'RESOLVIDA', 'duplicidade sumiu → resolvida');
  // A divergência continua divergência (outro valor): a baixa permanece.
  assert.equal(depois.find((p) => p.chave === 'V:3357919')!.situacao, 'BAIXADA');

  // Linx v3 transforma a divergência em duplicidade: a natureza mudou, a baixa não vale mais.
  await importar(db, 'LINX', 'e', [
    linxReg(4, '3357918', 'NUMERICO', 10000), linxReg(5, '3357919', 'NUMERICO', 10000), linxReg(9, '3357919', 'NUMERICO', 10000),
  ]);
  await processar(db, 'Importação Linx v3');
  const p3 = await pend(db, 'V:3357919');
  assert.equal(p3.categoria, 'DUPLICIDADE_POTENCIAL');
  assert.equal(p3.situacao, 'ABERTA');
  assert.ok((await eventos(db)).some((e) => e.tipo === 'PENDENCIA_REABERTA' && e.valor_anterior === 'BAIXADA (DIVERGENCIA_VALOR)'));
  await db.close();
});

test('14. registro que SOME numa reimportação não se resolve sozinho: fica "a confirmar" e bloqueia o fechamento', async () => {
  const db = await cenario();
  const div = await pend(db, 'V:3357919');
  assert.equal(div.situacao, 'ABERTA');
  // Linx v2 sem a linha da venda 3357919 (cupom 1005) e sem a linha vazia.
  await importar(db, 'LINX', 'c', [linxReg(4, '3357918', 'NUMERICO', 10000), linxReg(6, '3357920', 'NUMERICO', 5000), linxReg(7, '3357920', 'NUMERICO', 5000)]);
  await processar(db, 'Importação Linx v2 incompleta');
  const ps = await pendencias(db);
  // 3357919 ainda existe na Floracell: continua pendente, agora como venda não localizada no Linx (mesma chave).
  assert.equal(ps.find((p) => p.chave === 'V:3357919')!.categoria, 'FLORACELL_SEM_LINX');
  // A linha vazia (cupom 1008) sumiu do arquivo: a pendência fica "a confirmar", não "resolvida".
  const vazia = ps.find((p) => p.chave.startsWith('LX:'))!;
  assert.equal(vazia.situacao, 'A_CONFIRMAR');
  const v = (await q<{ v: { pode_fechar: boolean; itens: { item: string; ok: boolean }[] } }>(db, 'select mani_verificar_fechamento($1, $2) v', [ORG, OUT]))[0].v;
  assert.ok(v.itens.some((i) => i.item.startsWith('Registros que sumiram') && !i.ok));
  assert.equal(v.pode_fechar, false);
  // Conferida: baixa como registro cancelado libera.
  await q(db, 'select mani_baixar_pendencia($1, $2, $3, $4)', [vazia.id, 'REGISTRO_CANCELADO', 'Cupom cancelado', 'Loja confirmou o cancelamento do cupom 1008 no Linx.']);
  assert.equal((await pend(db, vazia.chave)).situacao, 'BAIXADA');
  // Se a linha voltar num arquivo seguinte, a pendência reabre.
  await importar(db, 'LINX', 'e', [linxReg(4, '3357918', 'NUMERICO', 10000), linxReg(8, null, 'VAZIO', 500)]);
  await processar(db, 'Importação Linx v3');
  assert.equal((await pend(db, vazia.chave)).situacao, 'BAIXADA', 'mesma categoria: baixa mantida');
  await db.close();
});

test('15. linha inválida no arquivo vira pendência REGISTRO_INVALIDO', async () => {
  const db = await criarBanco();
  await importar(db, 'LINX', 'a', [{ ...linxReg(4, '3357918', 'NUMERICO', 1000), nr_ecf: null, valido: false }]);
  await importar(db, 'FLORACELL', 'b', [floraReg(3, '3357918', 1000)]);
  await processar(db, 'Importação');
  const ps = await pendencias(db);
  assert.ok(ps.some((p) => p.categoria === 'REGISTRO_INVALIDO' && p.situacao === 'ABERTA'));
  assert.ok(ps.some((p) => p.chave === 'V:3357918' && p.categoria === 'FLORACELL_SEM_LINX'), 'a venda da Floracell não concilia com uma linha inválida');
  await db.close();
});
