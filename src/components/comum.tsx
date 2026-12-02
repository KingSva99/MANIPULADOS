import type { ReactNode } from 'react';
import { Campo, Entrada, Etiqueta } from './ui';
import type { StatusLote } from '../lib/manipulados/api';
import type { Ocorrencia } from '../lib/manipulados/tipos';

/** Seletor de mês/ano (competência). Guarda sempre yyyy-mm-01. */
export function SeletorCompetencia({ valor, aoMudar }: { valor: string; aoMudar: (c: string) => void }) {
  return (
    <Campo rotulo="Período (mês)">
      <Entrada
        type="month"
        value={valor.slice(0, 7)}
        onChange={(e) => e.target.value && aoMudar(`${e.target.value}-01`)}
        className="w-44"
      />
    </Campo>
  );
}

export type SituacaoFonte = 'NAO_IMPORTADA' | 'AGUARDANDO_VALIDACAO' | 'IMPORTADA' | 'COM_ERROS';

export const ROTULO_SITUACAO: Record<SituacaoFonte, { texto: string; cor: string }> = {
  NAO_IMPORTADA: { texto: 'Não importada', cor: 'cinza' },
  AGUARDANDO_VALIDACAO: { texto: 'Aguardando validação', cor: 'ambar' },
  IMPORTADA: { texto: 'Importada', cor: 'verde' },
  COM_ERROS: { texto: 'Com erros', cor: 'vermelho' },
};

export function EtiquetaSituacao({ situacao }: { situacao: SituacaoFonte }) {
  const s = ROTULO_SITUACAO[situacao];
  return <Etiqueta cor={s.cor}>{s.texto}</Etiqueta>;
}

export function EtiquetaLote({ status }: { status: StatusLote }) {
  const mapa: Record<StatusLote, [string, string]> = {
    IMPORTADO: ['Importado', 'verde'],
    COM_ERROS: ['Com erros', 'vermelho'],
    SUBSTITUIDO: ['Substituído', 'cinza'],
  };
  return <Etiqueta cor={mapa[status][1]}>{mapa[status][0]}</Etiqueta>;
}

/** Cor da faixa e do número de um indicador (só status usa verde/âmbar/vermelho). */
export type CorIndicador = 'accent' | 'sucesso' | 'alerta' | 'perigo' | 'neutro';
const FAIXA: Record<CorIndicador, string> = {
  accent: 'border-l-marinho-700', sucesso: 'border-l-emerald-600', alerta: 'border-l-amber-600', perigo: 'border-l-red-600', neutro: 'border-l-slate-300',
};
const NUMERO: Record<CorIndicador, string> = {
  accent: 'text-marinho-700', sucesso: 'text-emerald-700', alerta: 'text-amber-700', perigo: 'text-red-700', neutro: 'text-slate-900',
};

/** Converte a cor antiga (classe de texto) na cor do indicador. */
const deClasse = (c?: string): CorIndicador =>
  !c ? 'neutro' : c.includes('emerald') ? 'sucesso' : c.includes('red') ? 'perigo' : c.includes('amber') ? 'alerta' : c.includes('marinho') ? 'accent' : 'neutro';

/**
 * Indicador no formato `kpi-card` da Conciliação de Cartões: faixa colorida
 * à esquerda, rótulo em versalete, número em Inter Tight. Clicável quando
 * filtra a tela (e marcado quando o filtro está ativo).
 */
export function Indicador({ rotulo, valor, apoio, cor = 'neutro', ativo = false, aoClicar, compacto = false, dica }: {
  rotulo: string; valor: ReactNode; apoio?: ReactNode; cor?: CorIndicador; ativo?: boolean; aoClicar?: () => void; compacto?: boolean; dica?: string;
}) {
  const classe = `flex min-w-0 flex-col gap-0.5 rounded-lg border border-l-[3.5px] border-slate-200 text-left transition-all duration-200
    ${FAIXA[cor]} ${compacto ? 'px-4 py-3' : 'px-5 pt-[18px] pb-4'}
    ${ativo ? 'bg-slate-100 ring-1 ring-marinho-700/25' : 'bg-white'}
    ${aoClicar ? 'cursor-pointer hover:border-slate-300 hover:shadow-[0_8px_24px_rgba(15,24,38,0.08)]' : ''}`;
  const corpo = (
    <>
      <span className="text-[0.68rem] leading-snug font-semibold tracking-[.08em] text-slate-500 uppercase">{rotulo}</span>
      <span className={`font-display leading-none font-black tracking-[-0.03em] tabular-nums ${compacto ? 'mt-1 text-[1.3rem]' : 'mt-1.5 text-[1.65rem]'} ${NUMERO[cor]}`}>{valor}</span>
      {apoio && <span className="mt-1.5 text-[0.72rem] leading-snug text-slate-500">{apoio}</span>}
    </>
  );
  return aoClicar
    ? <button type="button" onClick={aoClicar} title={dica} aria-pressed={ativo} className={classe}>{corpo}</button>
    : <div title={dica} className={classe}>{corpo}</div>;
}

/** Grade de indicadores (`kpi-grid`): colunas automáticas de 185px no mínimo. */
export function GradeIndicadores({ children, minimo = 185 }: { children: ReactNode; minimo?: number }) {
  return <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${minimo}px, 1fr))` }}>{children}</div>;
}

/** Barra de filtros (`tv2-filters`): um cartão com busca, seletores e ações. */
export function BarraFiltros({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-[18px] py-3.5">{children}</div>;
}

/** Número pequeno dentro de cartões e modais — mesmo desenho do indicador, compacto. */
export function Numero({ rotulo, valor, cor, dica }: { rotulo: string; valor: ReactNode; cor?: string; dica?: string }) {
  return <Indicador rotulo={rotulo} valor={valor} cor={deClasse(cor)} compacto dica={dica} />;
}

/** Ocorrências agrupadas por código, com as primeiras linhas de exemplo. */
export function ListaOcorrencias({ ocorrencias, limite = 8 }: { ocorrencias: Pick<Ocorrencia, 'nivel' | 'codigo' | 'linha_origem' | 'mensagem' | 'valor_original'>[]; limite?: number }) {
  if (ocorrencias.length === 0) {
    return <p className="text-sm text-emerald-700">Nenhum erro ou alerta.</p>;
  }
  const grupos = new Map<string, typeof ocorrencias>();
  for (const o of ocorrencias) {
    const k = `${o.nivel}|${o.codigo}`;
    grupos.set(k, [...(grupos.get(k) ?? []), o]);
  }
  const ordenados = [...grupos.entries()].sort(([a], [b]) => (a.startsWith('ERRO') ? -1 : 1) - (b.startsWith('ERRO') ? -1 : 1));
  return (
    <ul className="space-y-2">
      {ordenados.map(([k, lista]) => {
        const [nivel, codigo] = k.split('|');
        const doArquivo = lista.filter((o) => o.linha_origem === null);
        const deLinha = lista.filter((o) => o.linha_origem !== null);
        return (
          <li key={k} className={`rounded-lg px-3 py-2 text-sm ring-1 ${nivel === 'ERRO' ? 'bg-red-50/60 ring-red-100' : 'bg-amber-50/60 ring-amber-100'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Etiqueta cor={nivel === 'ERRO' ? 'vermelho' : 'ambar'}>{nivel === 'ERRO' ? 'Erro' : 'Alerta'}</Etiqueta>
              <span className="font-mono text-xs text-slate-600">{codigo}</span>
              <span className="text-xs text-slate-500">{lista.length} ocorrência(s)</span>
            </div>
            {doArquivo.map((o, i) => <p key={i} className="mt-1 text-slate-700">{o.mensagem}</p>)}
            {deLinha.length > 0 && (
              <>
                <p className="mt-1 text-slate-700">{deLinha[0].mensagem}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Linhas: {deLinha.slice(0, limite).map((o) => o.linha_origem).join(', ')}
                  {deLinha.length > limite ? ` … e mais ${deLinha.length - limite}` : ''}
                </p>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
