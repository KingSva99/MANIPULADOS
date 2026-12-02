import * as XLSX from 'xlsx';

/**
 * Exportação dos relatórios. Dois formatos:
 * - XLSX (abre direto no Excel, uma aba por seção);
 * - CSV com ";" e UTF-8 com BOM (o que o Excel em português e a SaaS esperam).
 * Valores monetários saem em reais (número), datas em dd/mm/aaaa,
 * identificadores sempre como texto (zeros à esquerda preservados).
 */

export type Valor = string | number | null | undefined;
export interface Coluna<T> { titulo: string; valor: (x: T) => Valor; tipo?: 'texto' | 'numero' | 'moeda' | 'data' }
export interface Secao { nome: string; linhas: Valor[][]; cabecalho: string[] }

export function montarSecao<T>(nome: string, itens: T[], colunas: Coluna<T>[]): Secao {
  return {
    nome,
    cabecalho: colunas.map((c) => c.titulo),
    linhas: itens.map((x) => colunas.map((c) => {
      const v = c.valor(x);
      if (v === null || v === undefined) return null;
      if (c.tipo === 'moeda') return typeof v === 'number' ? v / 100 : v;
      if (c.tipo === 'data' && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
      if (c.tipo === 'texto' || c.tipo === undefined) return typeof v === 'number' ? String(v) : v;
      return v;
    })),
  };
}

const escaparCsv = (v: Valor): string => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'number' ? v.toLocaleString('pt-BR', { useGrouping: false, maximumFractionDigits: 2 }) : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function paraCsv(secao: Secao): string {
  const linhas = [secao.cabecalho, ...secao.linhas].map((l) => l.map(escaparCsv).join(';'));
  return '﻿' + linhas.join('\r\n') + '\r\n';
}

export function paraXlsx(secoes: Secao[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const s of secoes) {
    const ws = XLSX.utils.aoa_to_sheet([s.cabecalho, ...s.linhas]);
    // Identificadores (texto) continuam texto no Excel: sem conversão para número.
    ws['!cols'] = s.cabecalho.map((c) => ({ wch: Math.min(60, Math.max(10, c.length + 2)) }));
    XLSX.utils.book_append_sheet(wb, ws, s.nome.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
  }
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

/** Dispara o download no navegador. */
export function baixarArquivo(nome: string, conteudo: string | Uint8Array, tipo: string) {
  const blob = new Blob([typeof conteudo === 'string' ? conteudo : conteudo.slice()], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const TIPO_CSV = 'text/csv;charset=utf-8';
