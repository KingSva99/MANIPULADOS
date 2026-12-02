import type { Origem, Resultado, Status } from '../conciliacao/tipos.ts';

export interface Filtros {
  busca?: string;
  status?: Status | '';
  origem?: Origem | '';
  filial?: string;
  somenteComAviso?: boolean;
}

export type Ordem = 'venda' | 'valor_desc' | 'diferenca_desc' | 'status' | 'data_desc' | 'data_asc';

type R = Pick<Resultado, 'venda' | 'protocolo' | 'chave_comparacao' | 'status' | 'origem' | 'filial' | 'avisos'
  | 'valor_floracell_centavos' | 'valor_linx_centavos' | 'diferenca_centavos' | 'data_referencia' | 'cliente'>;

/**
 * Busca por número da venda ou protocolo: compara o texto como foi digitado
 * e também sem o "#" e sem letras finais (as mesmas regras do motor).
 */
export function filtrarResultados<T extends R>(rs: T[], f: Filtros): T[] {
  const b = (f.busca ?? '').trim().toUpperCase();
  const bNum = b.replace(/^#/, '');
  return rs.filter((r) =>
    (!f.status || r.status === f.status)
    && (!f.origem || r.origem === f.origem)
    && (!f.filial || r.filial === f.filial)
    && (!f.somenteComAviso || (r.avisos?.length ?? 0) > 0)
    && (!b || (r.venda ?? '').toUpperCase().includes(bNum) || (r.protocolo ?? '').toUpperCase().includes(b)
      || (r.chave_comparacao ?? '').includes(bNum) || (r.cliente ?? '').toUpperCase().includes(b)));
}

export function ordenarResultados<T extends R>(rs: T[], ordem: Ordem): T[] {
  const v = (x: number | null | undefined) => x ?? -Infinity;
  const copia = [...rs];
  switch (ordem) {
    case 'valor_desc': return copia.sort((a, b) => v(b.valor_floracell_centavos ?? b.valor_linx_centavos) - v(a.valor_floracell_centavos ?? a.valor_linx_centavos));
    case 'diferenca_desc': return copia.sort((a, b) => Math.abs(v(b.diferenca_centavos)) - Math.abs(v(a.diferenca_centavos)) || 0);
    case 'status': return copia.sort((a, b) => a.status.localeCompare(b.status));
    case 'data_desc': return copia.sort((a, b) => (b.data_referencia ?? '').localeCompare(a.data_referencia ?? ''));
    case 'data_asc': return copia.sort((a, b) => (a.data_referencia ?? '9999').localeCompare(b.data_referencia ?? '9999'));
    // Com número de venda primeiro; sem venda (só protocolo) depois; sem nada por último.
    default: return copia.sort((a, b) => {
      const grupo = (r: R) => (r.venda ? 0 : r.protocolo ? 1 : 2);
      const texto = (r: R) => r.venda ?? r.protocolo ?? '';
      return grupo(a) - grupo(b) || texto(a).localeCompare(texto(b), 'pt-BR', { numeric: true });
    });
  }
}

export function paginar<T>(xs: T[], pagina: number, porPagina: number): { itens: T[]; paginas: number; pagina: number } {
  const paginas = Math.max(1, Math.ceil(xs.length / porPagina));
  const p = Math.min(Math.max(1, pagina), paginas);
  return { itens: xs.slice((p - 1) * porPagina, p * porPagina), paginas, pagina: p };
}
