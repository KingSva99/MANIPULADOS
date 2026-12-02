import { ORIENTACAO } from '../lib/manipulados/gestao/pendencias';
import { useEffect, useMemo, useState } from 'react';
import { Botao, CABECALHO_TABELA, CELULA_TABELA, Cabecalho, Cartao, Erro, TituloCartao } from '../components/ui';
import { Numero, SeletorCompetencia } from '../components/comum';
import { ROTULO_ERRO, ROTULO_ORIGEM, ROTULO_STATUS } from '../components/status';
import { rotuloBaixa, ROTULO_SITUACAO } from '../components/TratarPendencia';
import { COLUNAS_ANALITICO } from './Conciliacao';
import { listarExecucoes, resultadosDaExecucao, type Execucao, type ResultadoSalvo } from '../lib/manipulados/conciliacao/api';
import { execucoesVigentes, listarPendencias, type Pendencia, emAberto } from '../lib/manipulados/gestao/api';
import { calcularIndicadores, CATEGORIAS_PENDENCIA, contarPor, diasEmAberto, reincidencia, tempoMedioResolucao, resumoPendencias } from '../lib/manipulados/gestao/indicadores';
import { baixarArquivo, montarSecao, paraCsv, paraXlsx, TIPO_CSV, TIPO_XLSX, type Coluna, type Secao } from '../lib/manipulados/gestao/exportar';
import type { ErroOperacional, Origem, Status } from '../lib/manipulados/conciliacao/tipos';
import { formatarCentavos, formatarCompetencia, inteiro } from '../lib/format';

const pct = (x: number) => `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const tipoPend = (p: Pendencia) => (p.erro_operacional ? ROTULO_ERRO[p.erro_operacional as ErroOperacional] : ROTULO_STATUS[p.categoria as Status]?.texto ?? p.categoria);

const COLUNAS_PENDENCIAS: Coluna<Pendencia>[] = [
  { titulo: 'Tipo', valor: tipoPend },
  { titulo: 'Venda', valor: (p) => p.venda },
  { titulo: 'Protocolo', valor: (p) => p.protocolo },
  { titulo: 'Origem', valor: (p) => ROTULO_ORIGEM[(p.origem ?? 'NAO_IDENTIFICADA') as Origem] },
  { titulo: 'Loja', valor: (p) => p.filial },
  { titulo: 'Valor (R$)', valor: (p) => p.valor_centavos, tipo: 'moeda' },
  { titulo: 'Situação', valor: (p) => ROTULO_SITUACAO[p.situacao].texto },
  { titulo: 'Responsável', valor: (p) => p.responsavel },
  { titulo: 'Dias em aberto', valor: (p) => diasEmAberto(p.aberta_em, p.resolvida_em ?? new Date()), tipo: 'numero' },
  { titulo: 'Identificada em', valor: (p) => p.aberta_em.slice(0, 10), tipo: 'data' },
  { titulo: 'Resolução', valor: (p) => (p.resolucao_tipo ? rotuloBaixa(p.resolucao_tipo) : null) },
  { titulo: 'Justificativa', valor: (p) => p.resolucao_justificativa },
  { titulo: 'Motivo', valor: (p) => p.motivo },
];

export function Relatorios({ competencia, aoMudarCompetencia }: { competencia: string; aoMudarCompetencia: (c: string) => void }) {
  const [resultados, setResultados] = useState<ResultadoSalvo[] | null>(null);
  const [execucao, setExecucao] = useState<Execucao | null>(null);
  const [pendMes, setPendMes] = useState<Pendencia[]>([]);
  const [pendTodas, setPendTodas] = useState<Pendencia[]>([]);
  const [serie, setSerie] = useState<Execucao[]>([]);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let vivo = true;
    setResultados(null);
    (async () => {
      const [ex, todas, vigs] = await Promise.all([listarExecucoes(competencia), listarPendencias(), execucoesVigentes()]);
      const vig = ex.find((e) => e.vigente) ?? null;
      const rs = vig ? await resultadosDaExecucao(vig.id) : [];
      if (!vivo) return;
      setExecucao(vig); setResultados(rs); setPendTodas(todas); setPendMes(todas.filter((p) => p.competencia === competencia)); setSerie(vigs);
    })().catch((e: unknown) => vivo && setErro((e as Error).message));
    return () => { vivo = false; };
  }, [competencia]);

  const ind = useMemo(() => calcularIndicadores(resultados ?? []), [resultados]);
  const valorLinx = (resultados ?? []).reduce((s, r) => s + (r.valor_linx_centavos ?? 0), 0);
  const valorFlora = (resultados ?? []).reduce((s, r) => s + (r.valor_floracell_centavos ?? 0), 0);
  const tmr = tempoMedioResolucao(pendTodas);
  const reinc = reincidencia(pendTodas);
  const abertasMes = pendMes.filter((p) => emAberto(p.situacao));
  const rp = resumoPendencias(pendMes);
  const porLoja = contarPor(abertasMes, (p) => p.filial);
  const evolucao = serie.map((e) => {
    const c = e.contagens; const base = e.total - (c.AGUARDANDO_ARQUIVO ?? 0);
    const pend = CATEGORIAS_PENDENCIA.reduce((s, k) => s + (c[k] ?? 0), 0);
    const abertas = pendTodas.filter((p) => p.competencia === e.competencia && (emAberto(p.situacao))).length;
    return { competencia: e.competencia, total: e.total, conciliado: c.CONCILIADO ?? 0, pct: base ? (c.CONCILIADO ?? 0) / base : 0, pendentes: pend, abertas };
  });

  function secoes(): Secao[] {
    const resumo = montarSecao('Resumo executivo', [
      ['Competência', formatarCompetencia(competencia)], ['Vendas analisadas', ind.total], ['Conciliadas', ind.conciliado],
      ['Conciliadas com aviso', ind.conciliadoComAviso], ['Pendentes', ind.pendente], ['Aguardando vínculo', ind.aguardandoVinculo],
      ['Aguardando arquivo/período', ind.aguardandoArquivo], ['% conciliado', pct(ind.percentualConciliado)],
      ['Valor conciliado (R$)', ind.valorConciliadoCentavos / 100], ['Valor pendente (R$)', ind.valorPendenteCentavos / 100],
      ['Valor Linx total (R$)', valorLinx / 100], ['Valor Floracell total (R$)', valorFlora / 100],
      ...CATEGORIAS_PENDENCIA.map((c) => [`Pendência: ${ROTULO_STATUS[c].texto}`, ind.porStatus[c]] as [string, number]),
    ], [{ titulo: 'Indicador', valor: (x) => x[0] }, { titulo: 'Valor', valor: (x) => x[1], tipo: 'numero' }]);
    const indicadores = montarSecao('Indicadores', evolucao, [
      { titulo: 'Competência', valor: (e) => formatarCompetencia(e.competencia) }, { titulo: 'Vendas', valor: (e) => e.total, tipo: 'numero' },
      { titulo: 'Conciliadas', valor: (e) => e.conciliado, tipo: 'numero' }, { titulo: '% conciliado', valor: (e) => Math.round(e.pct * 1000) / 10, tipo: 'numero' },
      { titulo: 'Pendências (resultado)', valor: (e) => e.pendentes, tipo: 'numero' }, { titulo: 'Pendências em aberto', valor: (e) => e.abertas, tipo: 'numero' },
    ]);
    const reincid = montarSecao('Reincidência', reinc, [
      { titulo: 'Loja', valor: (x) => x.filial }, { titulo: 'Problema', valor: (x) => ROTULO_ERRO[x.problema as ErroOperacional] ?? ROTULO_STATUS[x.problema as Status]?.texto ?? x.problema },
      { titulo: 'Meses', valor: (x) => x.meses.map(formatarCompetencia).join(', ') }, { titulo: 'Ocorrências', valor: (x) => x.total, tipo: 'numero' },
    ]);
    return [resumo, montarSecao('Analítico', resultados ?? [], COLUNAS_ANALITICO), montarSecao('Pendências', pendMes, COLUNAS_PENDENCIAS), indicadores, reincid];
  }

  const nome = `relatorio-manipulados-${competencia.slice(0, 7)}`;
  const exportarTudo = () => baixarArquivo(`${nome}.xlsx`, paraXlsx(secoes()), TIPO_XLSX);
  const exportarCsv = (i: number, sufixo: string) => baixarArquivo(`${nome}-${sufixo}.csv`, paraCsv(secoes()[i]), TIPO_CSV);

  /** Uma aba por loja com o que ela precisa corrigir, mais uma aba de resumo — para enviar às lojas. */
  function exportarPorLoja() {
    const porLojaMap = new Map<string, Pendencia[]>();
    for (const p of abertasMes) { const k = p.filial ?? 'Sem loja'; porLojaMap.set(k, [...(porLojaMap.get(k) ?? []), p]); }
    const lojas = [...porLojaMap.keys()].sort((a, b) => (Number(a) || 9999) - (Number(b) || 9999));
    const cupom = (p: Pendencia) => (p.chave.startsWith('LX:') || p.chave.startsWith('INV:L:') ? p.chave.split(':').at(-1) ?? null : null);
    const colunas: Coluna<Pendencia>[] = [
      { titulo: 'O que aconteceu', valor: tipoPend },
      { titulo: 'Cupom Linx', valor: cupom },
      { titulo: 'Protocolo digitado', valor: (p) => p.protocolo },
      { titulo: 'Venda', valor: (p) => p.venda },
      { titulo: 'Valor (R$)', valor: (p) => p.valor_centavos, tipo: 'moeda' },
      { titulo: 'Dias em aberto', valor: (p) => diasEmAberto(p.aberta_em, new Date()), tipo: 'numero' },
      { titulo: 'O que fazer', valor: (p) => ORIENTACAO[p.categoria]?.acao ?? null },
      { titulo: 'Detalhe', valor: (p) => p.motivo },
    ];
    const resumo = montarSecao('Resumo por loja', lojas.map((l) => ({ l, xs: porLojaMap.get(l)! })), [
      { titulo: 'Loja', valor: (x) => x.l },
      { titulo: 'Pendências', valor: (x) => x.xs.length, tipo: 'numero' },
      { titulo: 'Valor (R$)', valor: (x) => x.xs.reduce((s, p) => s + (p.valor_centavos ?? 0), 0), tipo: 'moeda' },
      { titulo: 'Principal problema', valor: (x) => contarPor(x.xs, tipoPend)[0]?.chave ?? null },
    ]);
    const abas = lojas.map((l) => montarSecao(l === 'Sem loja' ? l : `Loja ${l.padStart(2, '0')}`, porLojaMap.get(l)!, colunas));
    baixarArquivo(`pendencias-por-loja-${competencia.slice(0, 7)}.xlsx`, paraXlsx([resumo, ...abas]), TIPO_XLSX);
  }

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Relatórios" descricao="Resumo do mês e arquivos para exportar."
        acao={<div className="flex items-end gap-3"><SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />
          <Botao variante="primario" onClick={exportarTudo} disabled={!execucao}>Exportar Excel completo</Botao></div>} />
      <Erro>{erro}</Erro>
      {resultados === null ? <p className="text-sm text-slate-400">Carregando…</p> : !execucao ? (
        <Cartao className="p-5 text-sm text-slate-600">Sem conciliação processada para {formatarCompetencia(competencia)}.</Cartao>
      ) : (
        <>
          <Cartao className="space-y-3 p-5">
            <TituloCartao titulo={`Resumo de ${formatarCompetencia(competencia)}`} />
            <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
              <Numero rotulo="% conciliado" valor={pct(ind.percentualConciliado)} cor="text-emerald-700" />
              <Numero rotulo="Conciliadas" valor={inteiro(ind.conciliado)} />
              <Numero rotulo="Pendentes em aberto" valor={inteiro(rp.abertas)} cor={rp.abertas ? 'text-red-700' : undefined} />
              <Numero rotulo="Valor em aberto" valor={formatarCentavos(rp.valorAbertas)} />
              <Numero rotulo="Justificadas" valor={`${inteiro(rp.justificadas)} · ${formatarCentavos(rp.valorJustificadas)}`} cor="text-marinho-700" />
            </div>
            <p className="text-xs text-slate-500">Linx {formatarCentavos(valorLinx)} · Floracell {formatarCentavos(valorFlora)} · {inteiro(ind.aguardandoArquivo)} aguardando arquivo{tmr !== null && ` · resolução média em ${tmr < 1 ? 'menos de 1 dia' : `${tmr.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} dia(s)`}`}</p>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
              <Botao tamanho="pequeno" variante="primario" onClick={exportarPorLoja} disabled={!abertasMes.length}>Pendências por loja (Excel, uma aba por loja)</Botao>
              <span className="ml-2 text-slate-500">Baixar em CSV:</span>
              <Botao tamanho="pequeno" variante="fantasma" onClick={() => exportarCsv(0, 'resumo')}>Resumo</Botao>
              <Botao tamanho="pequeno" variante="fantasma" onClick={() => exportarCsv(1, 'analitico')}>Vendas ({inteiro(resultados.length)})</Botao>
              <Botao tamanho="pequeno" variante="fantasma" onClick={() => exportarCsv(2, 'pendencias')}>Pendências ({inteiro(pendMes.length)})</Botao>
              <Botao tamanho="pequeno" variante="fantasma" onClick={() => exportarCsv(3, 'indicadores')}>Indicadores</Botao>
            </div>
          </Cartao>

          <Cartao className="space-y-4 p-5">
            <TituloCartao titulo="Evolução" />
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500 uppercase"><tr><th className="py-1">Mês</th><th className="w-1/2 pl-4">% conciliado</th><th className="text-right">Pendências em aberto</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {evolucao.map((e) => (
                  <tr key={e.competencia}>
                    <td className="py-1.5">{formatarCompetencia(e.competencia)}</td>
                    <td className="pl-4"><div className="flex items-center gap-2"><span className="h-2 flex-1 rounded-full bg-slate-100"><span className="block h-2 rounded-full bg-emerald-500/70" style={{ width: `${e.pct * 100}%` }} /></span><span className="w-12 text-right tabular-nums">{pct(e.pct)}</span></div></td>
                    <td className="text-right tabular-nums">{inteiro(e.abertas)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-5 md:grid-cols-2">
              <Lista titulo="Pendências por loja" itens={porLoja.map((x) => ({ ...x, chave: x.chave === '—' ? 'Sem loja' : `Loja ${x.chave}` }))} />
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-600 uppercase">Reincidência</p>
                {reinc.length === 0 ? <p className="text-sm text-slate-400">Aparece a partir do segundo mês.</p> : (
                  <ul className="space-y-1 text-sm">{reinc.slice(0, 10).map((r) => <li key={r.filial + r.problema}>Loja {r.filial}: {ROTULO_ERRO[r.problema as ErroOperacional] ?? ROTULO_STATUS[r.problema as Status]?.texto} — {r.meses.length} meses</li>)}</ul>
                )}
              </div>
            </div>
          </Cartao>
        </>
      )}
    </div>
  );
}

function Lista({ titulo, itens }: { titulo: string; itens: { chave: string; total: number }[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-slate-600 uppercase">{titulo}</p>
      <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
        {itens.slice(0, 12).map((i) => <tr key={i.chave}><td className={`${CELULA_TABELA} px-0 py-1`}>{i.chave}</td><td className={`${CABECALHO_TABELA} px-0 py-1 text-right tabular-nums`}>{inteiro(i.total)}</td></tr>)}
      </tbody></table>
    </div>
  );
}
