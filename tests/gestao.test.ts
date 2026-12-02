/**
 * Fase 3 — lógica de gestão: indicadores (9), exportação (10), filtros e
 * pesquisa (11), regras de baixa iguais às do banco.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { calcularIndicadores, CATEGORIAS_PENDENCIA, diasEmAberto, reincidencia, tempoMedioResolucao, type PendenciaResumo } from '../src/lib/manipulados/gestao/indicadores.ts';
import { filtrarResultados, ordenarResultados, paginar } from '../src/lib/manipulados/gestao/filtros.ts';
import { montarSecao, paraCsv, paraXlsx } from '../src/lib/manipulados/gestao/exportar.ts';
import { baixaPermitida, TIPOS_BAIXA } from '../src/lib/manipulados/gestao/pendencias.ts';
import { STATUS, type Resultado, type Status } from '../src/lib/manipulados/conciliacao/tipos.ts';
import { criarBanco, q } from './util/banco.ts';

let n = 0;
const res = (status: Status, extra: Partial<Resultado> = {}): Resultado => ({
  chave: `K${++n}`, status, etapa: 'IDENTIFICACAO', origem: 'NAO_IDENTIFICADA', motivos: ['m'], observacoes: [], erro_operacional: null,
  protocolo: null, chave_comparacao: null, venda: null, filial: '1', cliente: null, valor_linx_centavos: null, valor_floracell_centavos: null,
  diferenca_centavos: null, competencia_linx: null, competencia_floracell: null, linx_ids: [], floracell_ids: [], pedido_ids: [],
  sugestoes: [], campos_divergentes: [], avisos: [], data_referencia: null, ...extra,
});

test('9. indicadores consistentes: categorias somam o total; valores corretos', () => {
  const rs = [
    res('CONCILIADO', { valor_linx_centavos: 10000, valor_floracell_centavos: 10000, diferenca_centavos: 0 }),
    res('CONCILIADO', { valor_linx_centavos: 5000, valor_floracell_centavos: 5000, diferenca_centavos: 0, avisos: ['outro mês'] }),
    res('DIVERGENCIA_VALOR', { valor_linx_centavos: 7000, valor_floracell_centavos: 10000, diferenca_centavos: -3000 }),
    res('FLORACELL_SEM_LINX', { valor_floracell_centavos: 4000 }),
    res('PROTOCOLO_NAO_LOCALIZADO', { valor_linx_centavos: 2500, erro_operacional: 'PROTOCOLO_VAZIO' }),
    res('PENDENTE_VINCULO_SAAS', { valor_linx_centavos: 1000 }),
    res('AGUARDANDO_ARQUIVO', { valor_linx_centavos: 99999 }),
  ];
  const i = calcularIndicadores(rs);
  assert.equal(i.total, 7);
  assert.equal(i.conciliado + i.pendente + i.aguardandoArquivo, i.total, 'conciliado + pendente + aguardando = total');
  assert.equal(Object.values(i.porStatus).reduce((a, b) => a + b, 0), i.total);
  assert.equal(i.conciliadoComAviso, 1);
  assert.equal(i.aguardandoVinculo, 1);
  assert.equal(i.valorConciliadoCentavos, 15000);
  assert.equal(i.valorPendenteCentavos, 3000 + 4000 + 2500 + 1000, 'aguardando arquivo não entra no pendente');
  assert.equal(i.percentualConciliado, 2 / 6);
  assert.equal(CATEGORIAS_PENDENCIA.length + 2, STATUS.length, 'toda categoria está em pendência, conciliado ou aguardando');
  assert.equal(calcularIndicadores([]).percentualConciliado, 0);
});

test('9b. tempo em aberto, tempo médio de resolução e reincidência', () => {
  assert.equal(diasEmAberto('2026-11-01T10:00:00Z', '2026-11-11T09:00:00Z'), 9);
  const p = (filial: string, comp: string, extra: Partial<PendenciaResumo> = {}): PendenciaResumo => ({
    categoria: 'PROTOCOLO_NAO_LOCALIZADO', situacao: 'ABERTA', filial, erro_operacional: 'PROTOCOLO_VAZIO', competencia: comp,
    aberta_em: '2026-11-01T00:00:00Z', resolvida_em: null, resolucao_tipo: null, ...extra });
  const ps = [
    p('3', '2026-09-01'), p('3', '2026-10-01'), p('3', '2026-10-01'), p('1', '2026-10-01'),
    p('1', '2026-10-01', { situacao: 'RESOLVIDA', resolvida_em: '2026-11-03T00:00:00Z' }),
    p('2', '2026-10-01', { situacao: 'BAIXADA', resolvida_em: '2026-11-05T00:00:00Z' }),
  ];
  assert.equal(tempoMedioResolucao(ps), 3);
  assert.equal(tempoMedioResolucao([p('1', '2026-10-01')]), null);
  const r = reincidencia(ps);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], { filial: '3', problema: 'PROTOCOLO_VAZIO', meses: ['2026-09-01', '2026-10-01'], total: 3 });
});

test('11. filtros, pesquisa (com e sem "#", letra final), ordenação e paginação', () => {
  const rs = [
    res('CONCILIADO', { venda: '3357918', protocolo: '3357918-F', chave_comparacao: '3357918', filial: '1', valor_floracell_centavos: 100, data_referencia: '2026-10-02' }),
    res('PENDENTE_VINCULO_SAAS', { protocolo: '#60205', chave_comparacao: '60205', filial: '10', origem: 'SITE', valor_linx_centavos: 300, data_referencia: null }),
    res('DIVERGENCIA_VALOR', { venda: '0045871', protocolo: '0045871', chave_comparacao: '0045871', filial: '1', valor_floracell_centavos: 200, diferenca_centavos: -50, data_referencia: '2026-10-09', cliente: 'Maria' }),
  ];
  assert.equal(filtrarResultados(rs, { busca: '3357918' }).length, 1);
  assert.equal(filtrarResultados(rs, { busca: '3357918-f' }).length, 1);
  assert.equal(filtrarResultados(rs, { busca: '60205' }).length, 1);
  assert.equal(filtrarResultados(rs, { busca: '#60205' }).length, 1);
  assert.equal(filtrarResultados(rs, { busca: '0045871' }).length, 1);
  assert.equal(filtrarResultados(rs, { busca: 'maria' }).length, 1);
  assert.equal(filtrarResultados(rs, { status: 'CONCILIADO' }).length, 1);
  assert.equal(filtrarResultados(rs, { filial: '1' }).length, 2);
  assert.equal(filtrarResultados(rs, { origem: 'SITE' }).length, 1);
  assert.equal(filtrarResultados(rs, { filial: '1', status: 'DIVERGENCIA_VALOR' })[0].venda, '0045871');
  assert.deepEqual(ordenarResultados(rs, 'valor_desc').map((r) => r.valor_floracell_centavos ?? r.valor_linx_centavos), [300, 200, 100]);
  assert.deepEqual(ordenarResultados(rs, 'data_desc').map((r) => r.data_referencia), ['2026-10-09', '2026-10-02', null]);
  assert.equal(ordenarResultados(rs, 'venda')[0].venda, '0045871');
  const pg = paginar([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(pg, { itens: [3, 4], paginas: 3, pagina: 2 });
  assert.deepEqual(paginar([1, 2], 9, 2).pagina, 1);
});

test('10. exportação: CSV (BOM, ";", aspas, zeros à esquerda) e XLSX com os mesmos totais', () => {
  const itens = [
    { venda: '0045871', cliente: 'Silva; Maria "Mia"', valor: 12345, data: '2026-10-09' },
    { venda: '3357918', cliente: 'João', valor: 100, data: null },
  ];
  const s = montarSecao('Analítico', itens, [
    { titulo: 'Venda', valor: (x) => x.venda },
    { titulo: 'Cliente', valor: (x) => x.cliente },
    { titulo: 'Valor (R$)', valor: (x) => x.valor, tipo: 'moeda' },
    { titulo: 'Data', valor: (x) => x.data, tipo: 'data' },
  ]);
  const csv = paraCsv(s);
  assert.ok(csv.startsWith('﻿Venda;Cliente;Valor (R$);Data\r\n'));
  assert.ok(csv.includes('0045871;"Silva; Maria ""Mia""";123,45;09/10/2026'));
  assert.ok(csv.includes('3357918;João;1;\r\n'));

  const wb = XLSX.read(paraXlsx([s, montarSecao('Resumo', [{ k: 'Total', v: 2 }], [{ titulo: 'Item', valor: (x) => x.k }, { titulo: 'Qtde', valor: (x) => x.v, tipo: 'numero' }])]), { type: 'array' });
  assert.deepEqual(wb.SheetNames, ['Analítico', 'Resumo']);
  const linhas = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets['Analítico']);
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].Venda, '0045871', 'identificador continua texto');
  assert.equal(linhas.reduce((t, l) => t + Number(l['Valor (R$)']), 0), 124.45);
});

test('regras de baixa: a tela oferece exatamente o que o banco aceita', async () => {
  const db = await criarBanco();
  for (const cat of STATUS) {
    for (const { tipo } of TIPOS_BAIXA) {
      const banco = (await q<{ ok: boolean }>(db, 'select mani_baixa_permitida($1, $2) ok', [cat, tipo]))[0].ok;
      assert.equal(baixaPermitida(cat, tipo), banco, `${cat} × ${tipo}`);
    }
  }
  await db.close();
});

test('9c. pendências: em aberto × justificadas (baixa não conta como pendente)', async () => {
  const { resumoPendencias } = await import('../src/lib/manipulados/gestao/indicadores.ts');
  const r = resumoPendencias([
    { situacao: 'ABERTA', valor_centavos: 1000, categoria: 'DIVERGENCIA_VALOR' },
    { situacao: 'EM_ANALISE', valor_centavos: 500, categoria: 'DIVERGENCIA_VALOR' },
    { situacao: 'A_CONFIRMAR', valor_centavos: 200, categoria: 'FLORACELL_SEM_LINX' },
    { situacao: 'BAIXADA', valor_centavos: 1740, categoria: 'DIVERGENCIA_VALOR' },
    { situacao: 'RESOLVIDA', valor_centavos: 9999, categoria: 'DIVERGENCIA_VALOR' },
  ]);
  assert.deepEqual([r.abertas, r.valorAbertas, r.justificadas, r.valorJustificadas], [3, 1700, 1, 1740]);
  assert.equal(r.porCategoria.get('DIVERGENCIA_VALOR'), 2);
});
