import type { Resultado, Status } from './tipos.ts';

export interface Mudanca {
  chave: string;
  status_anterior: Status | null;   // null = resultado novo
  status_novo: Status | null;       // null = deixou de existir (ex.: pedido absorvido por uma venda)
  motivo: string;
}

/**
 * O que mudou de uma execução para a outra, pela chave estável.
 * Mesma entrada → lista vazia (reprocessar não gera ruído).
 */
export function compararExecucoes(anterior: Resultado[], atual: Resultado[]): Mudanca[] {
  const antes = new Map(anterior.map((r) => [r.chave, r]));
  const agora = new Map(atual.map((r) => [r.chave, r]));
  const out: Mudanca[] = [];
  for (const [k, r] of agora) {
    const a = antes.get(k);
    if (!a) out.push({ chave: k, status_anterior: null, status_novo: r.status, motivo: `Novo resultado: ${r.motivos[0] ?? r.status}` });
    else if (a.status !== r.status) out.push({ chave: k, status_anterior: a.status, status_novo: r.status, motivo: r.motivos[0] ?? r.status });
  }
  for (const [k, a] of antes) {
    if (!agora.has(k)) out.push({ chave: k, status_anterior: a.status, status_novo: null, motivo: 'Registro passou a fazer parte de outro resultado ou saiu do período.' });
  }
  return out;
}
