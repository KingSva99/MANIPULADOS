/**
 * Testes da Fase 1 — leitura, validação e normalização.
 * Rode com: npm test
 *
 * Fixtures sintéticas são geradas aqui mesmo (sem dados reais de clientes).
 * Se os arquivos reais de outubro estiverem disponíveis (variáveis
 * MANI_LINX_REAL e MANI_FLORACELL_REAL), roda também a conferência com eles.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as XLSX from 'xlsx';
import { prepararImportacao, caminhoStorage, montarPayload } from '../src/lib/manipulados/importar.ts';
import { detectarFormato } from '../src/lib/manipulados/planilha.ts';
import {
  classificarProtocolo, digitosPrincipais, normalizarIdentificador, valorParaCentavos,
  serialParaData, fracaoParaHora, extrairPeriodo,
} from '../src/lib/manipulados/normalizar.ts';
import { filialDoConvenio } from '../src/lib/manipulados/floracell.ts';
import type { RegistroFloracell, RegistroLinx } from '../src/lib/manipulados/tipos.ts';

// ------------------------------------------------------------------ fábricas

type Linha = (string | number | null)[];

function planilha(abas: Record<string, Linha[]>, bookType: 'xlsx' | 'xlml' = 'xlsx'): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [nome, linhas] of Object.entries(abas)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(linhas), nome);
  }
  const out = XLSX.write(wb, { type: 'array', bookType });
  return new Uint8Array(out as ArrayBuffer);
}

const CAB_FLORA = ['VENDEDOR', 'CONVENIO', 'CLIENTE', 'VENDA', 'PREVISAO ENTREGA', 'EMISSAO', 'HORA',
  'VALOR BRUTO', 'VALOR LIQUIDO', 'VALOR TOTAL LIQUIDO', 'DESCONTO APLICADO', 'NRPEDIDOECOMMERCE', 'ORIGEM'];
// 46296 = 2026-10-01
const fl = (venda: string | number, emissao = 46296, conv = 'Kalug 001 AS 2174 (Boleto) 944808'): Linha =>
  ['ANA', conv, 'Cliente Teste', venda, emissao + 1, emissao, 0.5, 100, 100, 55, 45, null, 5];

const CAB_LINX = ['Cd_emp', 'Nr_protocolo_manipulado', 'Nr_ecf', 'Cd_filial', 'Qt_it', 'Vlr_it'];
const linxArquivo = (linhas: Linha[], totais?: [number, number]) => planilha({
  'Relatório de protocolo de ...': [
    ['Relatório de protocolo de produtos manipulados'],
    ['Vendas Manipulados\nPeríodo consulta: 01/10/2026 à 31/10/2026\nFormulário.: PROTOCOLO_PRODUTOS_MANIPULADOS\n'],
    CAB_LINX,
    ...linhas,
    ['Totais', null, null, null, totais?.[0] ?? linhas.length, totais?.[1] ?? linhas.reduce((a, l) => a + Number(l[5] ?? 0), 0)],
    ['www.itecgyn.com.br'],
  ],
}, 'xlml');

const floraArquivo = (linhas: Linha[], extras: Record<string, Linha[]> = {}) =>
  planilha({ Planilha1: [['DE 01/10/2026 ATE 31/10/2026'], CAB_FLORA, ...linhas], ...extras });

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const OUT = '2026-10-01';

// ------------------------------------------------------------------ normalização

test('identificadores: texto preservado, sem perder zeros, letras ou sufixos', () => {
  assert.equal(normalizarIdentificador('  00123 '), '00123');
  assert.equal(normalizarIdentificador('3357918-f'), '3357918-F');
  assert.equal(normalizarIdentificador('2368458  F'), '2368458 F');
  assert.equal(normalizarIdentificador('#60205'), '#60205');
  assert.equal(normalizarIdentificador('   '), null);
});

test('classificação do protocolo não presume origem, só a forma', () => {
  assert.equal(classificarProtocolo(null), 'VAZIO');
  assert.equal(classificarProtocolo('#60205'), 'HASH_NUMERICO');
  assert.equal(classificarProtocolo('3357918'), 'NUMERICO');
  assert.equal(classificarProtocolo('00123'), 'NUMERICO');
  assert.equal(classificarProtocolo('3357918-F'), 'NUMERICO_COM_SUFIXO');
  assert.equal(classificarProtocolo('328904C'), 'NUMERICO_COM_SUFIXO');
  assert.equal(classificarProtocolo('0'), 'SUSPEITO_PLACEHOLDER');
  assert.equal(classificarProtocolo('11111'), 'SUSPEITO_PLACEHOLDER');
  assert.equal(classificarProtocolo('YAGO'), 'TEXTO');
  assert.equal(classificarProtocolo('232 ORÇ 3370547'), 'MISTO');
  assert.equal(digitosPrincipais('232 ORÇ 3370547'), '3370547');
  assert.equal(digitosPrincipais('00123'), '00123'); // zeros preservados no auxiliar também
  assert.equal(digitosPrincipais('#123'), null);     // menos de 4 dígitos: sem candidato
});

test('valores monetários em centavos', () => {
  assert.equal(valorParaCentavos(136), 13600);
  assert.equal(valorParaCentavos(58.8), 5880);
  assert.equal(valorParaCentavos('1.234,56'), 123456);
  assert.equal(valorParaCentavos('136.000000'), 13600);
  assert.equal(valorParaCentavos('R$ 10,5'), 1050);
  assert.equal(valorParaCentavos('abc'), null);
  assert.equal(valorParaCentavos(null), null);
});

test('datas e horas do Excel', () => {
  assert.equal(serialParaData(46296), '2026-10-01');
  assert.equal(serialParaData(0), null);
  assert.equal(fracaoParaHora(0.5416666666666666), '13:00:00');
  assert.deepEqual(extrairPeriodo('Período consulta: 01/10/2026 à 31/10/2026'), { inicio: '2026-10-01', fim: '2026-10-31' });
  assert.deepEqual(extrairPeriodo('DE 01/10/2026 ATE 31/10/2026'), { inicio: '2026-10-01', fim: '2026-10-31' });
  assert.equal(extrairPeriodo('DE 31/02/2026 ATE 31/10/2026'), null);
});

test('filial extraída do convênio Floracell mantém original e normalizada', () => {
  assert.deepEqual(filialDoConvenio('Kalug 001 AS 2174 (Boleto) 944808'), { original: '001', normalizada: '1' });
  assert.deepEqual(filialDoConvenio('Kalug 503 Boa Vista 26 (Boleto) 1165600'), { original: '503', normalizada: '503' });
  assert.equal(filialDoConvenio('Convênio sem número'), null);
});

// ------------------------------------------------------------------ arquivos

test('arquivo válido — Floracell', async () => {
  const prep = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes: floraArquivo([fl(3357285), fl(3357303)]) });
  assert.ok(prep.ok);
  const l = prep.leitura;
  assert.equal(l.bloqueante, false);
  assert.equal(l.contagem.total, 2);
  assert.equal(l.contagem.validas, 2);
  const r = l.registros[0] as RegistroFloracell;
  assert.equal(r.venda, '3357285');
  assert.equal(r.emissao, '2026-10-01');
  assert.equal(r.valor_bruto_centavos, 10000);
  assert.equal(r.valor_total_liquido_centavos, 5500);
  assert.equal(r.filial_convenio, '1');
  assert.equal(r.linha_origem, 3);
});

test('arquivo válido — Linx (SpreadsheetML 2003 .xls) com conferência de totais', async () => {
  const bytes = linxArquivo([[1, '#60205', 807531, 1, 1, 136], [null, '3357918-F', 8705, 503, 1, 149]]);
  assert.equal(detectarFormato(bytes), 'SPREADSHEETML_2003');
  const prep = await prepararImportacao('LINX', OUT, { nome: 'Arq_mani_10.xls', bytes });
  assert.ok(prep.ok);
  const l = prep.leitura;
  assert.equal(l.bloqueante, false);
  assert.equal(l.contagem.total, 2); // Totais e rodapé não viram registros
  const [a, b] = l.registros as RegistroLinx[];
  assert.equal(a.protocolo_normalizado, '#60205');
  assert.equal(b.cd_emp, '1');          // herdado do grupo
  assert.equal(b.cd_emp_original, null); // original preservado vazio
  assert.equal(b.protocolo_formato, 'NUMERICO_COM_SUFIXO');
  assert.ok(!l.ocorrencias.some((o) => o.codigo === 'TOTAIS_DIVERGENTES'));
});

test('Linx: totais divergentes geram alerta', async () => {
  const prep = await prepararImportacao('LINX', OUT, { nome: 'l.xls', bytes: linxArquivo([[1, '#1', 1, 1, 1, 10]], [1, 999]) });
  assert.ok(prep.ok);
  assert.ok(prep.leitura.ocorrencias.some((o) => o.codigo === 'TOTAIS_DIVERGENTES'));
});

test('arquivo inválido: extensão, conteúdo não-planilha, vazio e corrompido', async () => {
  const txt = new TextEncoder().encode('isto não é planilha');
  let p = await prepararImportacao('LINX', OUT, { nome: 'x.csv', bytes: txt });
  assert.ok(!p.ok && p.ocorrencias[0].codigo === 'EXTENSAO_INVALIDA');
  p = await prepararImportacao('LINX', OUT, { nome: 'x.xls', bytes: txt });
  assert.ok(!p.ok && p.ocorrencias[0].codigo === 'FORMATO_INVALIDO');
  p = await prepararImportacao('LINX', OUT, { nome: 'x.xls', bytes: new Uint8Array() });
  assert.ok(!p.ok && p.ocorrencias[0].codigo === 'ARQUIVO_VAZIO');
  // Falha durante o processamento: XLSX truncado no meio.
  const bom = floraArquivo([fl(1)]);
  p = await prepararImportacao('FLORACELL', OUT, { nome: 'x.xlsx', bytes: bom.slice(0, Math.floor(bom.length / 2)) });
  assert.ok(!p.ok, 'arquivo corrompido não pode ser aceito');
  assert.equal(p.ocorrencias[0].codigo, 'FORMATO_INVALIDO');
});

test('competência obrigatória e período do arquivo diferente do mês escolhido bloqueia', async () => {
  let p = await prepararImportacao('FLORACELL', '', { nome: 'f.xlsx', bytes: floraArquivo([fl(1)]) });
  assert.ok(!p.ok && p.ocorrencias[0].codigo === 'COMPETENCIA_INVALIDA');
  p = await prepararImportacao('FLORACELL', '2026-09-01', { nome: 'f.xlsx', bytes: floraArquivo([fl(1)]) });
  assert.ok(p.ok);
  assert.equal(p.leitura.bloqueante, true);
  assert.ok(p.leitura.ocorrencias.some((o) => o.codigo === 'PERIODO_DIFERENTE'));
});

test('colunas ausentes: bloqueia e diz quais faltam', async () => {
  const semValor = CAB_FLORA.filter((c) => c !== 'VALOR TOTAL LIQUIDO' && c !== 'VENDA');
  const bytes = planilha({ Planilha1: [['DE 01/10/2026 ATE 31/10/2026'], semValor, ['a', 'b']] });
  const p = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  assert.ok(p.ok);
  assert.equal(p.leitura.bloqueante, true);
  const faltas = p.leitura.ocorrencias.filter((o) => o.codigo === 'COLUNA_OBRIGATORIA_AUSENTE').map((o) => o.mensagem);
  assert.equal(faltas.length, 2);
  assert.ok(faltas.some((m) => m.includes('VENDA')));
  assert.ok(faltas.some((m) => m.includes('VALOR TOTAL LIQUIDO')));

  const linxSemEcf = planilha({ A: [['x'], CAB_LINX.filter((c) => c !== 'Nr_ecf'), [1, '#1', 1, 1, 1]] }, 'xlml');
  const q = await prepararImportacao('LINX', OUT, { nome: 'l.xls', bytes: linxSemEcf });
  assert.ok(q.ok && q.leitura.bloqueante);
  assert.ok(q.leitura.ocorrencias.some((o) => o.codigo === 'COLUNA_OBRIGATORIA_AUSENTE' && o.mensagem.includes('Nr_ecf')));
});

test('identificadores com zeros à esquerda (texto) são preservados', async () => {
  const p = await prepararImportacao('LINX', OUT, { nome: 'l.xls', bytes: linxArquivo([[1, '000123', 1, 1, 1, 10], [null, '0045-A', 2, 1, 1, 20]]) });
  assert.ok(p.ok);
  const [a, b] = p.leitura.registros as RegistroLinx[];
  assert.equal(a.protocolo_original, '000123');
  assert.equal(a.protocolo_normalizado, '000123');
  assert.equal(b.protocolo_normalizado, '0045-A');

  const f = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes: floraArquivo([fl('0003357285')]) });
  assert.ok(f.ok);
  assert.equal((f.leitura.registros[0] as RegistroFloracell).venda, '0003357285');
});

test('protocolo exportado como número é sinalizado (zeros já perdidos na origem)', async () => {
  const p = await prepararImportacao('LINX', OUT, { nome: 'l.xls', bytes: linxArquivo([[1, 3357918, 1, 1, 1, 10]]) });
  assert.ok(p.ok);
  assert.ok(p.leitura.ocorrencias.some((o) => o.codigo === 'PROTOCOLO_EXPORTADO_COMO_NUMERO'));
  assert.equal((p.leitura.registros[0] as RegistroLinx).protocolo_normalizado, '3357918');
});

test('múltiplas abas: só a de detalhe é importada; resumo é ignorado', async () => {
  const bytes = floraArquivo([fl(10), fl(11)], {
    Resumo: [['CONVENIO', 'TOTAL'], ['Kalug 001', 200]],
    Vazia: [],
  });
  const p = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  assert.ok(p.ok);
  assert.equal(p.leitura.aba, 'Planilha1');
  assert.equal(p.leitura.contagem.total, 2);
  assert.deepEqual(p.leitura.abas.map((a) => a.classificacao), ['DETALHE', 'IGNORADA', 'IGNORADA']);
});

test('múltiplas abas de detalhe: bloqueia em vez de somar', async () => {
  const bytes = floraArquivo([fl(10)], { Copia: [CAB_FLORA, fl(10)] });
  const p = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  assert.ok(p.ok && p.leitura.bloqueante);
  assert.ok(p.leitura.ocorrencias.some((o) => o.codigo === 'MULTIPLAS_ABAS_DETALHE'));
});

test('linhas duplicadas, vazias e inválidas são contadas', async () => {
  const bytes = floraArquivo([fl(10), fl(10), [null, null, null, null, null, null, null, null, null, null, null, null, null],
    ['ANA', 'Kalug 001', 'X', null, 1, 46296, 0.5, 1, 1, 1, 0, null, 5], // sem venda → inválida
    ['ANA', 'Kalug 001', 'X', 99, 1, 'ontem', 0.5, 1, 1, 1, 0, null, 5], // emissão inválida
  ]);
  const p = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  assert.ok(p.ok);
  const c = p.leitura.contagem;
  assert.equal(c.total, 4);
  assert.equal(c.vazias, 1);
  assert.equal(c.invalidas, 2);
  assert.equal(c.validas, 2);
  assert.equal(c.possiveis_duplicidades, 2);

  const lx = await prepararImportacao('LINX', OUT, { nome: 'l.xls', bytes: linxArquivo([[1, '#1', 5, 1, 1, 10], [null, '#1', 5, 1, 1, 10], [null, '#2', null, 1, 1, 10]]) });
  assert.ok(lx.ok);
  assert.equal(lx.leitura.contagem.possiveis_duplicidades, 2);
  assert.equal(lx.leitura.contagem.invalidas, 1);
});

test('reimportação do mesmo arquivo: mesmo hash, mesmo caminho e mesmo payload (idempotente)', async () => {
  const bytes = floraArquivo([fl(1), fl(2)]);
  const a = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  const b = await prepararImportacao('FLORACELL', OUT, { nome: 'outro-nome.xlsx', bytes: bytes.slice() });
  assert.ok(a.ok && b.ok);
  assert.equal(a.arquivo.sha256, b.arquivo.sha256);
  const org = '00000000-0000-0000-0000-000000000001';
  const ca = caminhoStorage(org, 'FLORACELL', a.arquivo.sha256, a.arquivo.extensao);
  assert.equal(ca, caminhoStorage(org, 'FLORACELL', b.arquivo.sha256, b.arquivo.extensao));
  assert.deepEqual(montarPayload(org, a, ca).registros, montarPayload(org, b, ca).registros);
  // Arquivo diferente → hash diferente → nova versão (não sobrescreve).
  const c = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes: floraArquivo([fl(1), fl(3)]) });
  assert.ok(c.ok);
  assert.notEqual(c.arquivo.sha256, a.arquivo.sha256);
});

test('arquivo original não é modificado pela leitura', async () => {
  const bytes = floraArquivo([fl(1)]);
  const antes = sha(bytes);
  const copia = bytes.slice();
  const p = await prepararImportacao('FLORACELL', OUT, { nome: 'f.xlsx', bytes });
  assert.ok(p.ok);
  assert.equal(sha(bytes), antes);
  assert.deepEqual(bytes, copia);
  assert.equal(p.arquivo.sha256, antes);
});

// ------------------------------------------------------------------ arquivos reais (opcional)

const REAL_LINX = process.env.MANI_LINX_REAL;
const REAL_FLORA = process.env.MANI_FLORACELL_REAL;

test('arquivos reais de outubro/2026 (se disponíveis)', { skip: !(REAL_LINX && REAL_FLORA && existsSync(REAL_LINX) && existsSync(REAL_FLORA)) }, async () => {
  for (const [fonte, caminho] of [['LINX', REAL_LINX!], ['FLORACELL', REAL_FLORA!]] as const) {
    const antesBytes = readFileSync(caminho);
    const antesHash = sha(antesBytes);
    const mtime = statSync(caminho).mtimeMs;
    const p = await prepararImportacao(fonte, OUT, { nome: caminho, bytes: new Uint8Array(antesBytes) });
    assert.ok(p.ok);
    assert.equal(p.leitura.bloqueante, false);
    assert.equal(p.leitura.contagem.invalidas, 0);
    if (fonte === 'LINX') {
      assert.equal(p.leitura.contagem.total, 1369);
      assert.equal(p.leitura.metadados.soma_valor_centavos, 16041458);
    } else {
      assert.equal(p.leitura.contagem.total, 1339);
      assert.equal(p.leitura.contagem.vazias, 1);
    }
    assert.equal(sha(readFileSync(caminho)), antesHash, 'arquivo real no disco não pode mudar');
    assert.equal(statSync(caminho).mtimeMs, mtime);
  }
});
