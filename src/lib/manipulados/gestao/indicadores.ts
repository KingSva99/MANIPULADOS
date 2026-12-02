import type { Resultado, Status } from '../conciliacao/tipos.ts';

/**
 * Indicadores do painel e dos relatórios — calculados só a partir dos
 * resultados reais gravados. Regra de consistência (testada): as categorias
 * somam exatamente o total analisado.
 */

type R = Pick<Resultado, 'status' | 'valor_linx_centavos' | 'valor_floracell_centavos' | 'diferenca_centavos' | 'filial' | 'erro_operacional' | 'avisos'>;

export const CATEGORIAS_PENDENCIA: Status[] = [
  'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'PENDENTE_VINCULO_SAAS', 'DIVERGENCIA_VALOR',
  'DIVERGENCIA_DATA', 'DUPLICIDADE_POTENCIAL', 'CONFLITO_VINCULO', 'PROTOCOLO_NAO_LOCALIZADO', 'REGISTRO_INVALIDO',
];

export interface Indicadores {
  total: number;
  conciliado: number;
  conciliadoComAviso: number;
  pendente: number;            // categorias de pendência (inclui erro operacional e vínculo)
  aguardandoVinculo: number;   // PENDENTE_VINCULO_SAAS
  aguardandoArquivo: number;   // AGUARDANDO_ARQUIVO (não é pendência: falta fonte/período)
  percentualConciliado: number; // conciliado / (total − aguardando arquivo)
  valorConciliadoCentavos: number;
  /** Diferenças das divergências + valor do lado que sobrou nas demais pendências. */
  valorPendenteCentavos: number;
  porStatus: Record<Status, number>;
}

/** Valor financeiro envolvido num resultado pendente. */
export function valorEnvolvido(r: R): number {
  if (r.diferenca_centavos !== null && r.diferenca_centavos !== undefined && r.valor_linx_centavos !== null && r.valor_floracell_centavos !== null) {
    return Math.abs(r.diferenca_centavos);
  }
  return Math.abs(r.valor_floracell_centavos ?? r.valor_linx_centavos ?? 0);
}

export function calcularIndicadores(rs: R[]): Indicadores {
  const porStatus = {
    CONCILIADO: 0, PENDENTE_VINCULO_SAAS: 0, LINX_SEM_FLORACELL: 0, FLORACELL_SEM_LINX: 0, PROTOCOLO_NAO_LOCALIZADO: 0,
    DIVERGENCIA_VALOR: 0, DIVERGENCIA_DATA: 0, DUPLICIDADE_POTENCIAL: 0, CONFLITO_VINCULO: 0, AGUARDANDO_ARQUIVO: 0, REGISTRO_INVALIDO: 0,
  } as Record<Status, number>;
  let valorConciliado = 0, valorPendente = 0, comAviso = 0;
  for (const r of rs) {
    porStatus[r.status]++;
    if (r.status === 'CONCILIADO') {
      valorConciliado += r.valor_floracell_centavos ?? 0;
      if (r.avisos?.length) comAviso++;
    } else if (r.status !== 'AGUARDANDO_ARQUIVO') {
      valorPendente += valorEnvolvido(r);
    }
  }
  const pendente = CATEGORIAS_PENDENCIA.reduce((s, c) => s + porStatus[c], 0);
  const base = rs.length - porStatus.AGUARDANDO_ARQUIVO;
  return {
    total: rs.length,
    conciliado: porStatus.CONCILIADO,
    conciliadoComAviso: comAviso,
    pendente,
    aguardandoVinculo: porStatus.PENDENTE_VINCULO_SAAS,
    aguardandoArquivo: porStatus.AGUARDANDO_ARQUIVO,
    percentualConciliado: base > 0 ? porStatus.CONCILIADO / base : 0,
    valorConciliadoCentavos: valorConciliado,
    valorPendenteCentavos: valorPendente,
    porStatus,
  };
}

// ------------------------------------------------------------------ pendências (gestão)

export interface PendenciaResumo {
  categoria: string;
  situacao: 'ABERTA' | 'EM_ANALISE' | 'BAIXADA' | 'RESOLVIDA' | 'A_CONFIRMAR';
  filial: string | null;
  erro_operacional: string | null;
  competencia: string;
  aberta_em: string;
  resolvida_em: string | null;
  resolucao_tipo: string | null;
}

/** Dias corridos entre a abertura e agora (ou a resolução). */
export function diasEmAberto(abertaEm: string, ate: string | Date = new Date()): number {
  const fim = typeof ate === 'string' ? Date.parse(ate) : ate.getTime();
  return Math.max(0, Math.floor((fim - Date.parse(abertaEm)) / 86_400_000));
}

/** Tempo médio de resolução (dias), considerando resolvidas e baixadas. */
export function tempoMedioResolucao(ps: PendenciaResumo[]): number | null {
  const fechadas = ps.filter((p) => p.resolvida_em && (p.situacao === 'RESOLVIDA' || p.situacao === 'BAIXADA'));
  if (!fechadas.length) return null;
  const total = fechadas.reduce((s, p) => s + (Date.parse(p.resolvida_em!) - Date.parse(p.aberta_em)) / 86_400_000, 0);
  return total / fechadas.length;
}

/** Lojas com o mesmo tipo de erro em mais de uma competência (reincidência). */
export function reincidencia(ps: PendenciaResumo[]): { filial: string; problema: string; meses: string[]; total: number }[] {
  const m = new Map<string, { meses: Set<string>; total: number }>();
  for (const p of ps) {
    if (!p.filial) continue;
    const problema = p.erro_operacional ?? p.categoria;
    const k = `${p.filial}|${problema}`;
    const x = m.get(k) ?? { meses: new Set<string>(), total: 0 };
    x.meses.add(p.competencia); x.total++;
    m.set(k, x);
  }
  return [...m.entries()]
    .filter(([, x]) => x.meses.size > 1)
    .map(([k, x]) => ({ filial: k.split('|')[0], problema: k.split('|')[1], meses: [...x.meses].sort(), total: x.total }))
    .sort((a, b) => b.meses.length - a.meses.length || b.total - a.total);
}

export function contarPor<T>(xs: T[], chave: (x: T) => string | null): { chave: string; total: number }[] {
  const m = new Map<string, number>();
  for (const x of xs) { const k = chave(x) ?? '—'; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([k, total]) => ({ chave: k, total })).sort((a, b) => b.total - a.total);
}

/**
 * Pendências separadas pela situação de tratamento: o que ainda precisa de
 * alguém (aberta, em análise, sumiu do arquivo) e o que já foi justificado
 * com baixa manual. A conciliação continua mostrando o fato; este resumo
 * mostra o trabalho.
 */
export function resumoPendencias(ps: { situacao: string; valor_centavos: number | null; categoria: string }[]) {
  const abertas = ps.filter((p) => p.situacao === 'ABERTA' || p.situacao === 'EM_ANALISE' || p.situacao === 'A_CONFIRMAR');
  const justificadas = ps.filter((p) => p.situacao === 'BAIXADA');
  const soma = (xs: typeof ps) => xs.reduce((s, p) => s + (p.valor_centavos ?? 0), 0);
  const porCategoria = new Map<string, number>();
  for (const p of abertas) porCategoria.set(p.categoria, (porCategoria.get(p.categoria) ?? 0) + 1);
  return { abertas: abertas.length, valorAbertas: soma(abertas), justificadas: justificadas.length, valorJustificadas: soma(justificadas), porCategoria };
}
