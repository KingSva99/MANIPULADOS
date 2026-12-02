import * as XLSX from 'xlsx';

/**
 * Leitura do arquivo em memória. O buffer recebido NUNCA é alterado: a
 * biblioteca lê uma cópia, e o hash é calculado antes e conferido depois.
 */

export type FormatoArquivo = 'XLSX' | 'XLS_BIFF' | 'SPREADSHEETML_2003' | 'DESCONHECIDO';

export const ROTULO_FORMATO: Record<FormatoArquivo, string> = {
  XLSX: 'XLSX (Excel 2007+)',
  XLS_BIFF: 'XLS binário (Excel 97-2003)',
  SPREADSHEETML_2003: 'SpreadsheetML 2003 (XML com extensão .xls)',
  DESCONHECIDO: 'Desconhecido',
};

/** Identifica o formato pelo CONTEÚDO, não pela extensão. */
export function detectarFormato(bytes: Uint8Array): FormatoArquivo {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'XLSX';
  }
  if (bytes.length >= 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return 'XLS_BIFF';
  }
  const inicio = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 2048));
  if (/^\s*<\?xml/.test(inicio) && inicio.includes('urn:schemas-microsoft-com:office:spreadsheet')) {
    return 'SPREADSHEETML_2003';
  }
  return 'DESCONHECIDO';
}

export interface Celula {
  /** Valor como a planilha guarda: texto, número, booleano ou null. */
  v: string | number | boolean | null;
  /** Tipo declarado na planilha: s = texto, n = número, b, e, d. */
  t: string | null;
}

export interface Aba {
  nome: string;
  /** Linha 0 do array = linha `primeiraLinha` do Excel (1-based). */
  primeiraLinha: number;
  linhas: Celula[][];
}

export interface Planilha {
  formato: FormatoArquivo;
  sistema1904: boolean;
  abas: Aba[];
}

export class ErroLeitura extends Error {}

export function lerPlanilha(bytes: Uint8Array): Planilha {
  const formato = detectarFormato(bytes);
  if (formato === 'DESCONHECIDO') {
    throw new ErroLeitura('O arquivo não é uma planilha XLS/XLSX reconhecida.');
  }

  let wb: XLSX.WorkBook;
  try {
    // `.slice()` = a biblioteca trabalha numa cópia; o original fica intacto.
    wb = XLSX.read(bytes.slice(), { type: 'array', cellDates: false, cellText: false, cellNF: false, dense: true });
  } catch (e) {
    throw new ErroLeitura(`Não foi possível ler a planilha: ${(e as Error).message}`);
  }

  const sistema1904 = Boolean(wb.Workbook?.WBProps?.date1904);

  const abas: Aba[] = wb.SheetNames.map((nome) => {
    const ws = wb.Sheets[nome];
    const ref = ws['!ref'];
    if (!ref) return { nome, primeiraLinha: 1, linhas: [] };
    const faixa = XLSX.utils.decode_range(ref);
    const denso = (ws as unknown as { '!data'?: (XLSX.CellObject | undefined)[][] })['!data'] ?? [];
    const linhas: Celula[][] = [];
    for (let r = faixa.s.r; r <= faixa.e.r; r++) {
      const linha: Celula[] = [];
      for (let c = faixa.s.c; c <= faixa.e.c; c++) {
        const cel = denso[r]?.[c];
        if (!cel || cel.v === undefined || cel.v === null || cel.t === 'z') {
          linha.push({ v: null, t: null });
        } else {
          const v = cel.v instanceof Date ? cel.v.toISOString() : (cel.v as string | number | boolean);
          linha.push({ v: v === '' ? null : v, t: cel.t ?? null });
        }
      }
      linhas.push(linha);
    }
    return { nome, primeiraLinha: faixa.s.r + 1, linhas };
  });

  return { formato, sistema1904, abas };
}

/** SHA-256 em hexadecimal (navegador e Node). */
export async function sha256(bytes: Uint8Array): Promise<string> {
  const copia = bytes.slice();
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copia.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
