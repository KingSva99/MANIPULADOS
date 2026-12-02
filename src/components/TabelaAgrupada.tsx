import { Fragment, type ReactNode } from 'react';

/**
 * Tabela agrupada no padrão da Conciliação de Cartões (.grouped-table):
 * uma linha de grupo por loja — seta num quadradinho azul, nome em negrito,
 * pílula com a quantidade, totais e situação — e as linhas da loja recolhidas
 * embaixo, com recuo. No fim, a linha de totais com borda azul.
 */

export interface ColunaAgrupada<T> {
  titulo: string;
  direita?: boolean;
  celula: (item: T) => ReactNode;
  /** Valor da coluna na linha da loja e na linha de totais (opcional). */
  resumo?: (itens: T[]) => ReactNode;
  classe?: string;
}

export interface Grupo<T> { chave: string; titulo: string; itens: T[] }

export function TabelaAgrupada<T>({ grupos, colunas, abertos, aoAlternar, aoClicar, chaveItem, situacao, rotuloItens, rotuloTotal = 'Total' }: {
  grupos: Grupo<T>[];
  colunas: ColunaAgrupada<T>[];
  abertos: Set<string>;
  aoAlternar: (chave: string) => void;
  aoClicar?: (item: T) => void;
  chaveItem: (item: T) => string;
  /** Pílula de situação da loja (ex.: "✓ 100%" ou "12 pendentes"). */
  situacao?: (itens: T[]) => ReactNode;
  rotuloItens: (n: number) => string;
  rotuloTotal?: string;
}) {
  const todos = grupos.flatMap((g) => g.itens);
  const th = 'sticky top-0 z-[5] border-b border-slate-200 bg-slate-100 px-3.5 py-2.5 text-[0.7rem] font-semibold tracking-[.04em] text-slate-500 uppercase whitespace-nowrap';
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-[0.84rem]">
          <thead>
            <tr>
              {colunas.map((c) => <th key={c.titulo} className={`${th} ${c.direita ? 'text-right' : 'text-left'}`}>{c.titulo}</th>)}
              {situacao && <th className={`${th} text-left`}>Situação</th>}
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const aberto = abertos.has(g.chave);
              return (
                <Fragment key={g.chave}>
                  {/* Linha da loja */}
                  <tr onClick={() => aoAlternar(g.chave)} aria-expanded={aberto}
                    className="cursor-pointer bg-white transition-colors hover:bg-slate-100">
                    {colunas.map((c, i) => (
                      <td key={c.titulo} className={`border-b border-slate-200 px-3.5 py-3 text-[0.9rem] font-bold text-slate-900 ${c.direita ? 'text-right tabular-nums' : ''}`}>
                        {i === 0 ? (
                          <span className="flex items-center gap-2.5">
                            <span className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-marinho-50 text-marinho-700 transition-transform duration-200 ${aberto ? '' : '-rotate-90'}`}>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="6 9 12 15 18 9" /></svg>
                            </span>
                            <strong>{g.titulo}</strong>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.72rem] font-medium text-slate-500">{rotuloItens(g.itens.length)}</span>
                          </span>
                        ) : c.resumo ? c.resumo(g.itens) : null}
                      </td>
                    ))}
                    {situacao && <td className="border-b border-slate-200 px-3.5 py-3">{situacao(g.itens)}</td>}
                  </tr>
                  {/* Linhas da loja */}
                  {aberto && g.itens.map((item) => (
                    <tr key={chaveItem(item)} onClick={() => aoClicar?.(item)}
                      className={`transition-colors hover:bg-slate-100 ${aoClicar ? 'cursor-pointer' : ''}`}>
                      {colunas.map((c, i) => (
                        <td key={c.titulo} className={`border-b border-slate-200 py-2 pr-3.5 text-[0.82rem] whitespace-nowrap text-slate-600
                          ${i === 0 ? 'pl-[46px]' : 'pl-3.5'} ${c.direita ? 'text-right tabular-nums' : ''} ${c.classe ?? ''}`}>
                          {c.celula(item)}
                        </td>
                      ))}
                      {situacao && <td className="border-b border-slate-200 px-3.5 py-2" />}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
            {/* Totais */}
            <tr>
              {colunas.map((c, i) => (
                <td key={c.titulo} className={`border-t-2 border-marinho-700 bg-slate-100 px-3.5 py-3.5 text-[0.88rem] font-bold text-slate-900 ${c.direita ? 'text-right tabular-nums' : ''}`}>
                  {i === 0 ? <span className="flex items-center gap-2">{rotuloTotal}<span className="rounded-full bg-white px-2 py-0.5 text-[0.72rem] font-medium text-slate-500">{rotuloItens(todos.length)}</span></span>
                    : c.resumo ? c.resumo(todos) : null}
                </td>
              ))}
              {situacao && <td className="border-t-2 border-marinho-700 bg-slate-100 px-3.5 py-3.5">{situacao(todos)}</td>}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Pílula de situação de um grupo: verde quando tudo concilia, âmbar/vermelho quando não. */
export function PilulaSituacao({ ok, total, rotuloPendente = 'pendentes', justificadas = 0 }: { ok: number; total: number; rotuloPendente?: string; justificadas?: number }) {
  const pend = total - ok - justificadas;
  const pct = total ? Math.round((ok / total) * 100) : 0;
  if (total > 0 && pend === 0 && justificadas === 0) {
    return <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-[3px] text-[0.72rem] font-semibold text-emerald-700">✓ 100%</span>;
  }
  const extra = justificadas > 0 && <span className="text-[0.75rem] font-medium text-marinho-700">· {justificadas} justificada{justificadas === 1 ? '' : 's'}</span>;
  if (total > 0 && pend === 0) {
    return <span className="inline-flex items-center gap-2"><span className="inline-flex rounded-md bg-emerald-50 px-2 py-[3px] text-[0.72rem] font-semibold text-emerald-700">✓ tratado</span>{extra}</span>;
  }
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-flex rounded-md px-2 py-[3px] text-[0.72rem] font-semibold ${pct >= 50 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-700'}`}>{pct}%</span>
      <span className="text-[0.75rem] font-medium text-slate-500">{pend} {rotuloPendente}</span>
      {extra}
    </span>
  );
}

/** Agrupa por loja, em ordem numérica ("Sem loja" por último). */
export function agruparPorLoja<T>(itens: T[], loja: (x: T) => string | null): Grupo<T>[] {
  const m = new Map<string, T[]>();
  for (const x of itens) { const k = loja(x) ?? '—'; m.set(k, [...(m.get(k) ?? []), x]); }
  return [...m.entries()]
    .sort(([a], [b]) => (a === '—' ? 1 : b === '—' ? -1 : Number(a) - Number(b)))
    .map(([k, xs]) => ({ chave: k, titulo: k === '—' ? 'Sem loja' : `Loja ${k.padStart(2, '0')}`, itens: xs }));
}
