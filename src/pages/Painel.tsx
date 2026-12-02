import { useEffect, useState } from 'react';
import { Botao, Cabecalho, Cartao, Erro, Etiqueta, TituloCartao } from '../components/ui';
import { GradeIndicadores, Indicador, SeletorCompetencia } from '../components/comum';
import { ROTULO_STATUS } from '../components/status';
import { listarLotes, type Lote } from '../lib/manipulados/api';
import { listarExecucoes, resultadosDaExecucao, type Execucao, type ResultadoSalvo } from '../lib/manipulados/conciliacao/api';
import { listarFechamentos, listarPendencias, type Fechamento, type Pendencia } from '../lib/manipulados/gestao/api';
import { calcularIndicadores, CATEGORIAS_PENDENCIA, resumoPendencias } from '../lib/manipulados/gestao/indicadores';
import type { Status } from '../lib/manipulados/conciliacao/tipos';
import type { Aba, Navegar } from '../App';
import { formatarCentavos, formatarCompetencia, formatarData, formatarDataHora, inteiro } from '../lib/format';

interface Dados {
  execucao: Execucao | null; resultados: ResultadoSalvo[]; lotes: Lote[]; fechamento: Fechamento | null; pendencias: Pendencia[];
}

export function Painel({ competencia, aoMudarCompetencia, navegar }: {
  competencia: string; aoMudarCompetencia: (c: string) => void; navegar: Navegar;
}) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    setD(null);
    (async () => {
      const [ex, lotes, fech, pend] = await Promise.all([listarExecucoes(competencia), listarLotes({ competencia }), listarFechamentos(competencia), listarPendencias(competencia)]);
      const vig = ex.find((e) => e.vigente) ?? null;
      const resultados = vig ? await resultadosDaExecucao(vig.id) : [];
      if (vivo) setD({ execucao: vig, resultados, lotes, fechamento: fech.find((f) => f.situacao === 'FECHADO') ?? null, pendencias: pend });
    })().catch((e: unknown) => vivo && setErro((e as Error).message));
    return () => { vivo = false; };
  }, [competencia]);

  const ind = d ? calcularIndicadores(d.resultados) : null;
  const linx = d?.lotes.find((l) => l.fonte === 'LINX' && l.status !== 'SUBSTITUIDO') ?? null;
  const flora = d?.lotes.find((l) => l.fonte === 'FLORACELL' && l.status !== 'SUBSTITUIDO') ?? null;
  const ultimaImportacao = [linx, flora].filter(Boolean).map((l) => l!.criado_em).sort().at(-1);
  const desatualizado = Boolean(d?.execucao && ultimaImportacao && d.execucao.criado_em < ultimaImportacao);
  const periodosDiferentes = Boolean(linx && flora && (linx.periodo_inicio !== flora.periodo_inicio || linx.periodo_fim !== flora.periodo_fim));
  const rp = resumoPendencias(d?.pendencias ?? []);
  const pct = (x: number) => `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Painel" descricao={formatarCompetencia(competencia)}
        acao={<SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />} />
      <Erro>{erro}</Erro>
      {!d ? <p className="text-sm text-slate-400">Carregando…</p> : (
        <>
          {d.fechamento && (
            <div className="rounded-lg bg-marinho-50 px-4 py-2.5 text-sm text-marinho-800 ring-1 ring-marinho-100">
              Mês <strong>fechado</strong> em {formatarDataHora(d.fechamento.fechado_em)}.
            </div>
          )}

          {/* Indicadores principais */}
          {ind && d.execucao ? (
            <GradeIndicadores>
              <Indicador rotulo="Conciliadas" valor={pct(ind.percentualConciliado)} apoio={`${inteiro(ind.conciliado)} vendas · ${formatarCentavos(ind.valorConciliadoCentavos)}`} cor="sucesso" aoClicar={() => navegar('vendas', { status: 'CONCILIADO' })} />
              <Indicador rotulo="Pendentes em aberto" valor={inteiro(rp.abertas)} apoio={`${formatarCentavos(rp.valorAbertas)} envolvidos`} cor={rp.abertas ? 'perigo' : 'neutro'} aoClicar={() => navegar('pendencias')} />
              <Indicador rotulo="Justificadas" valor={inteiro(rp.justificadas)} apoio={`${formatarCentavos(rp.valorJustificadas)} com baixa manual`} cor="accent" aoClicar={() => navegar('vendas', { justificadas: true })} />
              <Indicador rotulo="Aguardando arquivo" valor={inteiro(ind.aguardandoArquivo)} apoio="falta o mês anterior ou o seguinte" cor="alerta" aoClicar={() => navegar('vendas', { status: 'AGUARDANDO_ARQUIVO' })} />
              <Indicador rotulo="Vendas analisadas" valor={inteiro(ind.total)} apoio={`${inteiro(ind.conciliadoComAviso)} conciliadas com aviso`} cor="accent" aoClicar={() => navegar('vendas')} />
            </GradeIndicadores>
          ) : (
            <Cartao className="p-5 text-sm text-slate-600">Ainda não há conciliação processada para este mês. Importe os arquivos e processe em <button className="font-medium text-marinho-700 underline" onClick={() => navegar('vendas')}>Vendas</button>.</Cartao>
          )}

          <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
            {/* Distribuição das pendências */}
            <Cartao className="p-5">
              <TituloCartao titulo="Pendências em aberto por tipo" />
              {ind && d.execucao ? (
                <ul className="mt-3 divide-y divide-slate-100">
                  {CATEGORIAS_PENDENCIA.filter((c) => (rp.porCategoria.get(c) ?? 0) > 0).map((c) => {
                    const n = rp.porCategoria.get(c) ?? 0;
                    const total = ind.porStatus[c];
                    const max = Math.max(1, ...CATEGORIAS_PENDENCIA.map((x) => rp.porCategoria.get(x) ?? 0));
                    return (
                      <li key={c}>
                        <button onClick={() => navegar('pendencias', { categoria: c })}
                          className="grid w-full grid-cols-[11rem_1fr_4rem] items-center gap-3 py-2 text-left text-sm hover:bg-slate-50">
                          <span className="text-slate-800">{ROTULO_STATUS[c as Status].texto}</span>
                          <span className="h-2 rounded-full bg-slate-100"><span className="block h-2 rounded-full bg-marinho-500/70" style={{ width: `${(n / max) * 100}%` }} /></span>
                          <span className="text-right tabular-nums" title={`${n} em aberto de ${total} no mês`}>{inteiro(n)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="mt-3 text-sm text-slate-400">—</p>}
              {ind && d.execucao && rp.abertas === 0 && <p className="mt-3 text-sm text-emerald-700">Nenhuma pendência em aberto.</p>}
            </Cartao>

            {/* Situação dos arquivos */}
            <Cartao className="p-5">
              <TituloCartao titulo="Arquivos do mês">
                <Botao variante="secundario" tamanho="pequeno" onClick={() => navegar('importar')}>Importar</Botao>
              </TituloCartao>
              <div className="mt-3 space-y-3">
                <Arquivo nome="Linx" lote={linx} />
                <Arquivo nome="Floracell" lote={flora} />
                {periodosDiferentes && <Alerta>Os arquivos não abrangem o mesmo período: Linx {formatarData(linx!.periodo_inicio)}–{formatarData(linx!.periodo_fim)} × Floracell {formatarData(flora!.periodo_inicio)}–{formatarData(flora!.periodo_fim)}.</Alerta>}
                {(!linx || !flora) && <Alerta>Falta {!linx && !flora ? 'Linx e Floracell' : !linx ? 'o Linx' : 'a Floracell'} deste mês.</Alerta>}
                <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-sm">
                  <span className="text-slate-500">Processamento</span>
                  {d.fechamento ? <Etiqueta cor="azul">Fechado</Etiqueta>
                    : !d.execucao ? <Etiqueta>Não processado</Etiqueta>
                      : desatualizado ? <Etiqueta cor="ambar">Desatualizado: reprocessar</Etiqueta>
                        : <span title={formatarDataHora(d.execucao.criado_em)}><Etiqueta cor="verde">Atualizado</Etiqueta></span>}
                </div>
              </div>
            </Cartao>
          </div>
        </>
      )}
    </div>
  );
}

function Arquivo({ nome, lote }: { nome: string; lote: Lote | null }) {
  if (!lote) return <div className="flex items-center justify-between text-sm"><span className="font-medium text-slate-800">{nome}</span><Etiqueta>Não importado</Etiqueta></div>;
  return (
    <div className="text-sm">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-800">{nome}</span>
        <Etiqueta cor={lote.status === 'COM_ERROS' ? 'vermelho' : 'verde'}>{lote.status === 'COM_ERROS' ? 'Com erros' : 'Importado'} · v{lote.versao}</Etiqueta>
      </div>
      <p className="truncate text-slate-600" title={lote.mani_arquivos?.nome_arquivo}>{lote.mani_arquivos?.nome_arquivo}</p>
      <p className="text-xs text-slate-500">
        Período {formatarData(lote.periodo_inicio)} a {formatarData(lote.periodo_fim)} · {inteiro(lote.total_linhas)} registros · importado {formatarDataHora(lote.criado_em)}
      </p>
    </div>
  );
}

const Alerta = ({ children }: { children: React.ReactNode }) => <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-100">{children}</p>;

export type { Aba };
