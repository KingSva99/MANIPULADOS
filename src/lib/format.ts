const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatarCentavos = (c: number | null | undefined) =>
  c === null || c === undefined ? '—' : moeda.format(c / 100);

/** "2026-10-31" → "31/10/2026" (sem fuso: a data é do calendário, não um instante). */
export const formatarData = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

export const formatarDataHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—';

export const formatarCompetencia = (c: string) => {
  const nomes = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const [a, m] = c.split('-').map(Number);
  return `${nomes[m - 1]}/${a}`;
};

/** Competência do mês anterior ao de hoje (o fechamento costuma ser do mês passado). */
export function competenciaPadrao(hoje = new Date()): string {
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export const formatarBytes = (b: number) =>
  b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`;

export const inteiro = (n: number) => n.toLocaleString('pt-BR');
