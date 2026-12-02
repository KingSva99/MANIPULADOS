import type { Celula } from './planilha.ts';
export { chaveCabecalho } from './normalizar.ts';

export const linhaVaziaTexto = (l: Celula[]) =>
  l.every((c) => c.v === null || (typeof c.v === 'string' && c.v.trim() === ''));

// ----------------------------------------------- formatação das mensagens ao operador

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Centavos → "R$ 1.234,56". */
export const brl = (centavos: number) => moeda.format(centavos / 100);

/** "2026-10-31" → "31/10/2026". */
export const dataBr = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

/** "2026-10-01" → "10/2026". */
export const mesAno = (competencia: string) => `${competencia.slice(5, 7)}/${competencia.slice(0, 4)}`;
