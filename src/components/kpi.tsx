import type { ReactNode } from 'react';

/**
 * O cartão de um número que vale a pena olhar antes de tudo.
 *
 * As cores saem da paleta da casa e cada uma tem um significado fixo:
 * marinho para o que foi lançado, âmbar para o que está vencendo, vermelho
 * para o que custa dinheiro. Um cartão âmbar quer dizer a mesma coisa em
 * qualquer tela — é isso que faz a cor ser lida sem legenda.
 */
const CORES = {
  marinho: { chip: 'bg-marinho-50 text-marinho-700', valor: 'text-marinho-900' },
  ambar:   { chip: 'bg-amber-50 text-amber-700',     valor: 'text-amber-700' },
  vermelho:{ chip: 'bg-red-50 text-red-600',         valor: 'text-red-600' },
} as const;

export type CorKpi = keyof typeof CORES;

export function CartaoKpi({ cor, icone, rotulo, valor, apoio, aoClicar }: {
  cor: CorKpi;
  icone: ReactNode;
  rotulo: string;
  valor: string;
  apoio?: string;
  /** Só quem tem para onde levar vira botão — seta que não leva a lugar
   *  nenhum ensina o operador a não clicar em seta. */
  aoClicar?: () => void;
}) {
  const c = CORES[cor];

  const conteudo = (
    <>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${c.chip}`}>
        {icone}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium text-slate-500">{rotulo}</span>
        <span className={`block text-2xl font-semibold tabular-nums ${c.valor}`}>{valor}</span>
        {apoio && <span className="block truncate text-xs text-slate-500">{apoio}</span>}
      </span>

      {aoClicar && (
        <svg
          width="16" height="16" viewBox="0 0 16 16" fill="none"
          stroke="currentColor" strokeWidth="1.5"
          className="shrink-0 self-center text-slate-300 transition-colors group-hover:text-marinho-600"
        >
          <path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </>
  );

  const classe = 'flex w-full items-start gap-3 rounded-xl bg-white px-4 py-4 text-left ring-1 ring-slate-200';

  if (!aoClicar) return <div className={classe}>{conteudo}</div>;

  return (
    <button
      type="button"
      onClick={aoClicar}
      className={`group ${classe} transition-colors hover:bg-slate-50`}
    >
      {conteudo}
    </button>
  );
}

/* ------------------------------------------------------------------ ícones
   Traço simples, sem preenchimento: a cor vem do chip em volta, então o
   mesmo desenho serve em qualquer um dos três estados. */

export function IconeBoletos() {
  return (
    <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3.5" y="2.5" width="13" height="15" rx="2" />
      <path d="M6.5 6.5h7M6.5 10h7M6.5 13.5h4" strokeLinecap="round" />
    </svg>
  );
}

export function IconeVencimento() {
  return (
    <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2.5" y="4" width="15" height="13.5" rx="2" />
      <path d="M2.5 8h15M6.5 2.5v3M13.5 2.5v3" strokeLinecap="round" />
    </svg>
  );
}

export function IconeTaxa() {
  return (
    <svg width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5">
      <ellipse cx="10" cy="5" rx="6.5" ry="2.5" />
      <path d="M3.5 5v10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5V5" strokeLinecap="round" />
      <path d="M3.5 10c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5" strokeLinecap="round" />
    </svg>
  );
}
