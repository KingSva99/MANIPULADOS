import type { Aba, Celula, FormatoArquivo } from './planilha.ts';
import type { FormatoProtocolo } from './normalizar.ts';
import { chaveCabecalho, linhaVaziaTexto } from './util.ts';

export type Fonte = 'LINX' | 'FLORACELL';
export type Nivel = 'ERRO' | 'ALERTA';

export interface Ocorrencia {
  /** Linha no arquivo (1-based, como o Excel mostra). `null` = o arquivo todo. */
  linha_origem: number | null;
  nivel: Nivel;
  codigo: string;
  coluna: string | null;
  valor_original: string | null;
  mensagem: string;
}

export interface ColunaLayout {
  campo: string;
  /** Nomes aceitos no cabeçalho (comparados sem acento/maiúsculas). */
  cabecalhos: string[];
  obrigatoria: boolean;
  descricao: string;
}

export interface Layout {
  fonte: Fonte;
  versao: string;
  nome: string;
  colunas: ColunaLayout[];
  observacoes: string[];
}

export interface AbaInspecionada {
  nome: string;
  linhas: number;
  classificacao: 'DETALHE' | 'IGNORADA';
  motivo: string;
}

export interface Contagem {
  total: number;
  validas: number;
  invalidas: number;
  vazias: number;
  possiveis_duplicidades: number;
}

export interface RegistroLinx {
  linha_origem: number;
  cd_emp_original: string | null;
  cd_emp: string | null;
  protocolo_original: string | null;
  protocolo_normalizado: string | null;
  protocolo_formato: FormatoProtocolo;
  protocolo_digitos: string | null;
  nr_ecf_original: string | null;
  nr_ecf: string | null;
  cd_filial_original: string | null;
  cd_filial: string | null;
  qt_original: string | null;
  qt: number | null;
  valor_original: string | null;
  valor_centavos: number | null;
  valido: boolean;
  alertas: string[];
  chave_duplicidade: string | null;
  original: Record<string, string | null>;
}

export interface RegistroFloracell {
  linha_origem: number;
  vendedor: string | null;
  convenio_original: string | null;
  convenio_normalizado: string | null;
  filial_convenio_original: string | null;
  filial_convenio: string | null;
  cliente_original: string | null;
  cliente_normalizado: string | null;
  venda_original: string | null;
  venda: string | null;
  previsao_entrega_original: string | null;
  previsao_entrega: string | null;
  emissao_original: string | null;
  emissao: string | null;
  hora_original: string | null;
  hora: string | null;
  valor_bruto_original: string | null;
  valor_bruto_centavos: number | null;
  valor_liquido_original: string | null;
  valor_liquido_centavos: number | null;
  valor_total_liquido_original: string | null;
  valor_total_liquido_centavos: number | null;
  desconto_aplicado_original: string | null;
  desconto_aplicado: number | null;
  pedido_ecommerce_original: string | null;
  pedido_ecommerce: string | null;
  origem_original: string | null;
  origem: string | null;
  valido: boolean;
  alertas: string[];
  chave_duplicidade: string | null;
  original: Record<string, string | null>;
}

export interface ResultadoLeitura<R> {
  fonte: Fonte;
  formato: FormatoArquivo;
  layout_versao: string;
  aba: string | null;
  abas: AbaInspecionada[];
  periodo_declarado: { inicio: string; fim: string } | null;
  periodo_observado: { inicio: string; fim: string } | null;
  metadados: Record<string, unknown>;
  registros: R[];
  ocorrencias: Ocorrencia[];
  contagem: Contagem;
  /** Há erro no ARQUIVO (formato, cabeçalho, coluna obrigatória): não pode ser confirmado. */
  bloqueante: boolean;
}

// ----------------------------------------------------------- utilidades de layout

export interface CabecalhoEncontrado {
  /** índice da linha do cabeçalho dentro de `aba.linhas` */
  indice: number;
  /** campo → índice da coluna */
  mapa: Record<string, number>;
  /** índice da coluna → nome como veio no arquivo */
  nomes: (string | null)[];
  faltando: ColunaLayout[];
}

/**
 * Procura, nas primeiras linhas da aba, a que melhor casa com o layout.
 * Não presume posição fixa: o relatório pode ganhar/perder linhas de título.
 */
export function acharCabecalho(aba: Aba, layout: Layout, limite = 30): CabecalhoEncontrado | null {
  let melhor: CabecalhoEncontrado | null = null;
  let melhorAcertos = 0;
  for (let i = 0; i < Math.min(aba.linhas.length, limite); i++) {
    const linha = aba.linhas[i];
    if (linhaVaziaTexto(linha)) continue;
    const nomes = linha.map((c) => (c.v === null ? null : String(c.v)));
    const chaves = nomes.map((n) => chaveCabecalho(n));
    const mapa: Record<string, number> = {};
    let acertos = 0;
    for (const col of layout.colunas) {
      const idx = chaves.findIndex((k) => col.cabecalhos.some((h) => chaveCabecalho(h) === k));
      if (idx >= 0) { mapa[col.campo] = idx; acertos++; }
    }
    if (acertos > melhorAcertos) {
      melhorAcertos = acertos;
      melhor = { indice: i, mapa, nomes, faltando: layout.colunas.filter((c) => c.obrigatoria && !(c.campo in mapa)) };
    }
  }
  return melhor;
}

export function celula(linha: Celula[], idx: number | undefined): Celula {
  if (idx === undefined) return { v: null, t: null };
  return linha[idx] ?? { v: null, t: null };
}

export function contarDuplicidades<R extends { chave_duplicidade: string | null; alertas: string[] }>(
  registros: R[], codigo: string,
): number {
  const grupos = new Map<string, R[]>();
  for (const r of registros) {
    if (!r.chave_duplicidade) continue;
    const g = grupos.get(r.chave_duplicidade) ?? [];
    g.push(r);
    grupos.set(r.chave_duplicidade, g);
  }
  let n = 0;
  for (const g of grupos.values()) {
    if (g.length < 2) continue;
    for (const r of g) { r.alertas.push(codigo); n++; }
  }
  return n;
}
