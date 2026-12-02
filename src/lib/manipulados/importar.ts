import { ErroLeitura, lerPlanilha, ROTULO_FORMATO, sha256, type FormatoArquivo } from './planilha.ts';
import { lerLinx } from './linx.ts';
import { lerFloracell } from './floracell.ts';
import { dataBr, mesAno } from './util.ts';
import type { Fonte, Ocorrencia, RegistroFloracell, RegistroLinx, ResultadoLeitura } from './tipos.ts';

/**
 * Preparação da importação — tudo que acontece ANTES de gravar:
 * formato, leitura, cabeçalho, validação linha a linha, período e hash.
 * Não toca no banco. O resultado é o que a tela mostra para conferência.
 */

export const TAMANHO_MAXIMO = 20 * 1024 * 1024;
const EXTENSOES = ['.xls', '.xlsx'];

export interface ArquivoEntrada {
  nome: string;
  bytes: Uint8Array;
}

export type Preparacao =
  | {
      ok: true;
      fonte: Fonte;
      competencia: string; // yyyy-mm-01
      arquivo: { nome: string; tamanho: number; sha256: string; formato: FormatoArquivo; rotuloFormato: string; extensao: string };
      leitura: ResultadoLeitura<RegistroLinx> | ResultadoLeitura<RegistroFloracell>;
    }
  | { ok: false; fonte: Fonte; ocorrencias: Ocorrencia[] };

const erro = (codigo: string, mensagem: string): Ocorrencia =>
  ({ linha_origem: null, nivel: 'ERRO', codigo, coluna: null, valor_original: null, mensagem });

export function competenciaValida(c: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])-01$/.test(c);
}

export function fimDoMes(competencia: string): string {
  const [a, m] = competencia.split('-').map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
}

export async function prepararImportacao(fonte: Fonte, competencia: string, entrada: ArquivoEntrada): Promise<Preparacao> {
  const nome = entrada.nome;
  const extensao = (nome.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

  if (!competenciaValida(competencia)) return { ok: false, fonte, ocorrencias: [erro('COMPETENCIA_INVALIDA', 'Selecione o período (mês/ano) antes de importar.')] };
  if (!EXTENSOES.includes(extensao)) return { ok: false, fonte, ocorrencias: [erro('EXTENSAO_INVALIDA', `Extensão "${extensao || '(nenhuma)'}" não aceita. Envie .xls ou .xlsx.`)] };
  if (entrada.bytes.length === 0) return { ok: false, fonte, ocorrencias: [erro('ARQUIVO_VAZIO', 'O arquivo está vazio.')] };
  if (entrada.bytes.length > TAMANHO_MAXIMO) return { ok: false, fonte, ocorrencias: [erro('ARQUIVO_GRANDE', 'Arquivo acima de 20 MB.')] };

  const hashAntes = await sha256(entrada.bytes);

  let planilha;
  try {
    planilha = lerPlanilha(entrada.bytes);
  } catch (e) {
    const msg = e instanceof ErroLeitura ? e.message : `Falha inesperada na leitura: ${(e as Error).message}`;
    return { ok: false, fonte, ocorrencias: [erro('FORMATO_INVALIDO', msg)] };
  }

  const leitura = fonte === 'LINX' ? lerLinx(planilha) : lerFloracell(planilha);

  // O arquivo original não pode ter mudado durante a leitura.
  const hashDepois = await sha256(entrada.bytes);
  if (hashAntes !== hashDepois) {
    return { ok: false, fonte, ocorrencias: [erro('ARQUIVO_ALTERADO', 'O conteúdo do arquivo mudou durante a leitura. Importação abortada.')] };
  }

  // Período do arquivo x período escolhido na tela.
  const fim = fimDoMes(competencia);
  const p = leitura.periodo_declarado;
  if (p && (p.inicio < competencia || p.fim > fim)) {
    leitura.ocorrencias.push({ linha_origem: null, nivel: 'ERRO', codigo: 'PERIODO_DIFERENTE',
      coluna: null, valor_original: `${p.inicio} a ${p.fim}`,
      mensagem: `O arquivo declara o período ${dataBr(p.inicio)} a ${dataBr(p.fim)}, fora do mês selecionado (${mesAno(competencia)}).` });
    leitura.bloqueante = true;
  }
  const o = leitura.periodo_observado;
  if (o && (o.inicio < competencia || o.fim > fim)) {
    leitura.ocorrencias.push({ linha_origem: null, nivel: 'ALERTA', codigo: 'DATAS_FORA_DO_MES',
      coluna: null, valor_original: `${o.inicio} a ${o.fim}`,
      mensagem: `Há registros com data fora do mês selecionado (${dataBr(o.inicio)} a ${dataBr(o.fim)}).` });
  }

  return {
    ok: true, fonte, competencia,
    arquivo: { nome, tamanho: entrada.bytes.length, sha256: hashAntes, formato: planilha.formato,
      rotuloFormato: ROTULO_FORMATO[planilha.formato], extensao },
    leitura,
  };
}

/** Caminho no Storage: <org>/<fonte>/<sha256><ext>. Mesmo conteúdo = mesmo caminho. */
export const caminhoStorage = (org: string, fonte: Fonte, hash: string, ext: string) =>
  `${org}/${fonte.toLowerCase()}/${hash}${ext}`;

/** Corpo enviado à função `mani_confirmar_importacao` (uma transação). */
export function montarPayload(org: string, prep: Extract<Preparacao, { ok: true }>, storagePath: string) {
  const l = prep.leitura;
  return {
    org_id: org,
    fonte: prep.fonte,
    competencia: prep.competencia,
    arquivo: {
      nome_arquivo: prep.arquivo.nome, tamanho_bytes: prep.arquivo.tamanho, sha256: prep.arquivo.sha256,
      formato: prep.arquivo.rotuloFormato, storage_path: storagePath,
    },
    lote: {
      layout_versao: l.layout_versao, aba: l.aba,
      periodo_inicio: l.periodo_declarado?.inicio ?? '', periodo_fim: l.periodo_declarado?.fim ?? '',
      total_linhas: l.contagem.total, linhas_validas: l.contagem.validas, linhas_invalidas: l.contagem.invalidas,
      linhas_vazias: l.contagem.vazias, possiveis_duplicidades: l.contagem.possiveis_duplicidades,
      metadados: { ...l.metadados, abas: l.abas, periodo_observado: l.periodo_observado },
    },
    registros: l.registros,
    erros: l.ocorrencias,
  };
}
