import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Botao, CELULA_TABELA, Cabecalho, Cartao, Entrada, Erro, Etiqueta, Modal, Selecao, Vazio,
} from '../components/ui';
import { BarraFiltros, GradeIndicadores, Indicador, SeletorCompetencia } from '../components/comum';
import { EtiquetaStatus, ROTULO_ORIGEM, ROTULO_STATUS } from '../components/status';
import { DetalheResultado } from '../components/DetalheResultado';
import { TratarPendencia, rotuloBaixa } from '../components/TratarPendencia';
import { PilulaSituacao, TabelaAgrupada, agruparPorLoja } from '../components/TabelaAgrupada';
import {
  listarExecucoes, mudancasDaExecucao, reprocessar, resultadosDaExecucao,
  type Execucao, type MudancaSalva, type ResultadoSalvo,
} from '../lib/manipulados/conciliacao/api';
import { listarPendencias, type Pendencia } from '../lib/manipulados/gestao/api';
import { filtrarResultados, ordenarResultados, type Ordem } from '../lib/manipulados/gestao/filtros';
import { baixarArquivo, montarSecao, paraXlsx, TIPO_XLSX, type Coluna } from '../lib/manipulados/gestao/exportar';
import { STATUS, type Status } from '../lib/manipulados/conciliacao/tipos';
import { formatarCentavos, formatarCompetencia, formatarDataHora, inteiro } from '../lib/format';

const somar = <T,>(xs: T[], v: (x: T) => number | null) => xs.reduce((t, x) => t + (v(x) ?? 0), 0);

export const COLUNAS_ANALITICO: Coluna<ResultadoSalvo>[] = [
  { titulo: 'Venda', valor: (r) => r.venda },
  { titulo: 'Protocolo', valor: (r) => r.protocolo },
  { titulo: 'Origem', valor: (r) => ROTULO_ORIGEM[r.origem] },
  { titulo: 'Loja', valor: (r) => r.filial },
  { titulo: 'Cliente', valor: (r) => r.cliente },
  { titulo: 'Data', valor: (r) => r.data_referencia, tipo: 'data' },
  { titulo: 'Valor Linx (R$)', valor: (r) => r.valor_linx_centavos, tipo: 'moeda' },
  { titulo: 'Valor Floracell (R$)', valor: (r) => r.valor_floracell_centavos, tipo: 'moeda' },
  { titulo: 'Diferença (R$)', valor: (r) => r.diferenca_centavos, tipo: 'moeda' },
  { titulo: 'Status', valor: (r) => ROTULO_STATUS[r.status].texto },
  { titulo: 'Aviso', valor: (r) => r.avisos?.join(' | ') || null },
  { titulo: 'Motivo', valor: (r) => r.motivos.join(' | ') },
];

/** Filtros rápidos: só aparecem os que têm venda. "Com aviso" é um recorte de Conciliado. */
type Filtro = Status | 'COM_AVISO' | 'JUSTIFICADAS' | 'NAO_LOCALIZADAS' | '';
const NAO_LOCALIZADAS: Status[] = ['LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX'];

export function Conciliacao({ competencia, aoMudarCompetencia, filtroInicial }: {
  competencia: string; aoMudarCompetencia: (c: string) => void; filtroInicial?: { status?: Status | ''; comAviso?: boolean; justificadas?: boolean };
}) {
  const [execucoes, setExecucoes] = useState<Execucao[] | null>(null);
  const [resultados, setResultados] = useState<ResultadoSalvo[] | null>(null);
  const [pendencias, setPendencias] = useState<Pendencia[]>([]);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [processando, setProcessando] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>(filtroInicial?.justificadas ? 'JUSTIFICADAS' : filtroInicial?.comAviso ? 'COM_AVISO' : filtroInicial?.status ?? '');
  const [filial, setFilial] = useState('');
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('venda');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [aberto, setAberto] = useState<ResultadoSalvo | null>(null);
  const [tratando, setTratando] = useState<Pendencia | null>(null);
  const [verHistorico, setVerHistorico] = useState(false);
  const [mudancasDe, setMudancasDe] = useState<Execucao | null>(null);

  const carregar = useCallback(async () => {
    setErro('');
    try {
      const ex = await listarExecucoes(competencia);
      setExecucoes(ex);
      const vig = ex.find((e) => e.vigente);
      const [rs, ps] = await Promise.all([vig ? resultadosDaExecucao(vig.id) : Promise.resolve([]), listarPendencias(competencia)]);
      setResultados(rs); setPendencias(ps);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [competencia]);

  useEffect(() => { setResultados(null); setExecucoes(null); void carregar(); }, [carregar]);

  async function processar() {
    setProcessando(true); setErro(''); setAviso('');
    try {
      const r = await reprocessar(competencia, 'Manual');
      setAviso(r.sem_mudanca ? 'Nada mudou desde o último processamento.'
        : r.primeiro ? 'Mês processado.' : `Reprocessado: ${inteiro(r.mudancas)} venda(s) mudaram de situação.`);
      await carregar();
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setProcessando(false);
    }
  }

  const vigente = execucoes?.find((e) => e.vigente) ?? null;
  const todos = useMemo(() => resultados ?? [], [resultados]);
  const filiais = useMemo(() => [...new Set(todos.map((r) => r.filial).filter((f): f is string => Boolean(f)))].sort((a, b) => Number(a) - Number(b)), [todos]);
  const pendPorChave = useMemo(() => new Map(pendencias.map((p) => [p.chave, p])), [pendencias]);
  /** Divergência/pendência que já recebeu baixa manual (justificada). */
  const justificada = useCallback((r: ResultadoSalvo) => r.status !== 'CONCILIADO' && pendPorChave.get(r.chave)?.situacao === 'BAIXADA', [pendPorChave]);
  const conta = useCallback((f: (r: ResultadoSalvo) => boolean) => todos.filter(f).length, [todos]);
  /** Só os quatro indicadores principais; o resto fica no seletor "Situação". */
  const indicadores = useMemo(() => {
    const naFlora = conta((r) => r.status === 'LINX_SEM_FLORACELL'), noLinx = conta((r) => r.status === 'FLORACELL_SEM_LINX');
    return [
      { valor: '' as Filtro, rotulo: 'Todas', n: todos.length },
      { valor: 'CONCILIADO' as Filtro, rotulo: 'Conciliadas', n: conta((r) => r.status === 'CONCILIADO') },
      { valor: 'NAO_LOCALIZADAS' as Filtro, rotulo: 'Vendas não localizadas', n: naFlora + noLinx, apoio: `${inteiro(noLinx)} no Linx · ${inteiro(naFlora)} na Floracell` },
      { valor: 'PROTOCOLO_NAO_LOCALIZADO' as Filtro, rotulo: 'Protocolo não localizado', n: conta((r) => r.status === 'PROTOCOLO_NAO_LOCALIZADO') },
    ];
  }, [todos, conta]);
  /** Todas as situações (para o seletor), só as que têm venda. */
  const situacoes = useMemo(() => {
    const out: { valor: Filtro; rotulo: string; n: number }[] = [];
    for (const st of STATUS) {
      const n = conta((r) => r.status === st);
      if (n) out.push({ valor: st, rotulo: ROTULO_STATUS[st].texto, n });
      if (st === 'CONCILIADO') { const a = conta((r) => r.status === 'CONCILIADO' && r.avisos?.length > 0); if (a) out.push({ valor: 'COM_AVISO', rotulo: 'Conciliado com aviso', n: a }); }
    }
    const nl = conta((r) => NAO_LOCALIZADAS.includes(r.status));
    if (nl) out.push({ valor: 'NAO_LOCALIZADAS', rotulo: 'Vendas não localizadas (Linx e Floracell)', n: nl });
    const j = conta(justificada);
    if (j) out.push({ valor: 'JUSTIFICADAS', rotulo: 'Justificadas (baixa manual)', n: j });
    return out;
  }, [conta, justificada]);
  const filtrados = useMemo(() => {
    const base = filtro === 'JUSTIFICADAS' ? todos.filter(justificada)
      : filtro === 'NAO_LOCALIZADAS' ? todos.filter((r) => NAO_LOCALIZADAS.includes(r.status)) : todos;
    const status = filtro === 'COM_AVISO' ? 'CONCILIADO' : filtro === 'JUSTIFICADAS' || filtro === 'NAO_LOCALIZADAS' ? '' : filtro;
    return ordenarResultados(filtrarResultados(base, { busca, filial, status, somenteComAviso: filtro === 'COM_AVISO' }), ordem);
  }, [todos, busca, filial, filtro, ordem, justificada]);
  const grupos = useMemo(() => agruparPorLoja(filtrados, (r) => r.filial), [filtrados]);
  const buscando = busca.trim().length > 0;

  function exportar() {
    const s = montarSecao(`Vendas ${competencia.slice(0, 7)}`, filtrados, COLUNAS_ANALITICO);
    baixarArquivo(`vendas-manipulados-${competencia.slice(0, 7)}.xlsx`, paraXlsx([s]), TIPO_XLSX);
  }
  const pendenciaDe = (r: ResultadoSalvo) => pendPorChave.get(r.chave) ?? null;

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Vendas"
        descricao={vigente ? `Processado em ${formatarDataHora(vigente.criado_em)}` : 'Cada venda cruzada entre plataforma, Linx e Floracell.'}
        acao={<div className="flex items-end gap-2">
          <SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />
          {vigente && <Botao variante="fantasma" onClick={() => setVerHistorico(true)}>Histórico</Botao>}
          <Botao variante={vigente ? 'secundario' : 'primario'} onClick={() => void processar()} disabled={processando}>
            {processando ? 'Processando…' : vigente ? 'Reprocessar' : 'Processar'}
          </Botao>
        </div>} />
      <Erro>{erro}</Erro>
      {aviso && <p role="status" className="text-sm text-marinho-800">{aviso}</p>}

      {execucoes !== null && !vigente && (
        <Cartao><Vazio titulo={`Ainda não há processamento para ${formatarCompetencia(competencia)}`}
          descricao="Importe os arquivos e clique em Processar." /></Cartao>
      )}

      {vigente && resultados && (
        <>
          <GradeIndicadores>
            {indicadores.map((c) => (
              <Indicador key={c.valor || 'todas'} compacto rotulo={c.rotulo} valor={inteiro(c.n)} apoio={c.apoio}
                cor={c.valor === '' ? 'accent' : c.valor === 'CONCILIADO' ? 'sucesso' : 'perigo'}
                ativo={filtro === c.valor} aoClicar={() => setFiltro(c.valor)} />
            ))}
          </GradeIndicadores>

          <BarraFiltros>
            <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} className="min-w-[220px] flex-1" placeholder="Buscar venda, protocolo ou cliente" aria-label="Buscar" />
            <Selecao value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} aria-label="Situação">
              <option value="">Todas as situações</option>
              {situacoes.map((x) => <option key={x.valor} value={x.valor}>{x.rotulo} ({inteiro(x.n)})</option>)}
            </Selecao>
            <Selecao value={filial} onChange={(e) => setFilial(e.target.value)} aria-label="Loja">
              <option value="">Todas as lojas</option>{filiais.map((f) => <option key={f} value={f}>Loja {f}</option>)}
            </Selecao>
            <Selecao value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} aria-label="Ordenar">
              <option value="venda">Ordenar por venda</option><option value="valor_desc">Maior valor</option>
              <option value="diferenca_desc">Maior diferença</option><option value="data_desc">Mais recentes</option>
            </Selecao>
            <span className="text-[0.8rem] text-slate-500">{inteiro(filtrados.length)} venda(s) em {inteiro(grupos.length)} loja(s)</span>
            <div className="ml-auto flex gap-2">
              <Botao variante="secundario" onClick={() => setAbertos(new Set(grupos.map((g) => g.chave)))}>▼ Expandir todas</Botao>
              <Botao variante="secundario" onClick={() => setAbertos(new Set())}>▶ Recolher todas</Botao>
              <Botao variante="secundario" onClick={exportar} disabled={!filtrados.length}>Exportar Excel</Botao>
            </div>
          </BarraFiltros>

          {filtrados.length === 0 ? <Cartao><Vazio titulo="Nenhuma venda com esses filtros" /></Cartao> : (
            <TabelaAgrupada
              grupos={grupos}
              abertos={buscando ? new Set(grupos.map((g) => g.chave)) : abertos}
              aoAlternar={(k) => setAbertos((a) => { const n = new Set(a); if (n.has(k)) n.delete(k); else n.add(k); return n; })}
              aoClicar={setAberto}
              chaveItem={(r) => r.id}
              rotuloItens={(n) => `${inteiro(n)} venda${n === 1 ? '' : 's'}`}
              colunas={[
                { titulo: 'Loja / venda', celula: (r) => <span className="font-mono text-slate-900">{r.venda ?? '—'}</span> },
                { titulo: 'Protocolo', celula: (r) => <span className="font-mono">{r.protocolo ?? '—'}</span>, classe: 'max-w-40 truncate' },
                { titulo: 'Cliente', celula: (r) => r.cliente ?? '—', classe: 'max-w-64 truncate' },
                { titulo: 'Linx', direita: true, celula: (r) => formatarCentavos(r.valor_linx_centavos), resumo: (xs) => formatarCentavos(somar(xs, (r) => r.valor_linx_centavos)) },
                { titulo: 'Floracell', direita: true, celula: (r) => formatarCentavos(r.valor_floracell_centavos), resumo: (xs) => formatarCentavos(somar(xs, (r) => r.valor_floracell_centavos)) },
                { titulo: 'Diferença', direita: true,
                  celula: (r) => r.diferenca_centavos ? <span className="text-red-700">{formatarCentavos(r.diferenca_centavos)}</span> : <span className="text-slate-400">—</span>,
                  resumo: (xs) => { const d = somar(xs, (r) => r.diferenca_centavos); return d ? <span className="text-red-700">{formatarCentavos(d)}</span> : <span className="text-slate-400">—</span>; } },
                { titulo: 'Situação',
                  celula: (r) => {
                    const p = pendPorChave.get(r.chave);
                    return (
                      <span className="flex items-center gap-1">
                        <EtiquetaStatus status={r.status} />
                        {justificada(r) && <span title={`${rotuloBaixa(p!.resolucao_tipo)}: ${p!.resolucao_justificativa ?? ''}`}><Etiqueta cor="azul">justificada</Etiqueta></span>}
                        {p?.situacao === 'A_CONFIRMAR' && <Etiqueta cor="ambar">sumiu do arquivo</Etiqueta>}
                        {r.avisos?.length > 0 && <span title={r.avisos.join(' | ')}><Etiqueta cor="ambar">aviso</Etiqueta></span>}
                      </span>
                    );
                  },
                  resumo: (xs) => <PilulaSituacao ok={xs.filter((r) => r.status === 'CONCILIADO').length} total={xs.length}
                    justificadas={xs.filter(justificada).length} rotuloPendente="em aberto" /> },
              ]}
            />
          )}
        </>
      )}

      {aberto && <DetalheResultado resultado={aberto} pendencia={pendenciaDe(aberto)} aoFechar={() => setAberto(null)}
        aoTratar={pendenciaDe(aberto) ? () => { setTratando(pendenciaDe(aberto)); setAberto(null); } : undefined} />}
      {tratando && <TratarPendencia pendencia={tratando} aoFechar={() => setTratando(null)} aoMudar={() => void carregar()} />}
      {verHistorico && execucoes && (
        <Modal aberto aoFechar={() => setVerHistorico(false)} titulo={`Processamentos de ${formatarCompetencia(competencia)}`}>
          <table className="w-full text-left text-sm"><tbody className="divide-y divide-slate-100">
            {execucoes.map((e) => (
              <tr key={e.id} className={e.vigente ? '' : 'text-slate-500'}>
                <td className={CELULA_TABELA}>{formatarDataHora(e.criado_em)}</td><td className={CELULA_TABELA}>{e.motivo}</td>
                <td className={CELULA_TABELA}>{inteiro(e.contagens.CONCILIADO ?? 0)} de {inteiro(e.total)} conciliadas</td>
                <td className={`${CELULA_TABELA} text-right`}>
                  {e.mudancas > 0 && <Botao tamanho="pequeno" variante="fantasma" onClick={() => setMudancasDe(e)}>{inteiro(e.mudancas)} mudança(s)</Botao>}
                </td>
              </tr>
            ))}
          </tbody></table>
        </Modal>
      )}
      {mudancasDe && <Mudancas execucao={mudancasDe} aoFechar={() => setMudancasDe(null)} />}
    </div>
  );
}

function Mudancas({ execucao, aoFechar }: { execucao: Execucao; aoFechar: () => void }) {
  const [lista, setLista] = useState<MudancaSalva[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { mudancasDaExecucao(execucao.id).then(setLista).catch((e: unknown) => setErro((e as Error).message)); }, [execucao.id]);
  const rot = (s: Status | null) => (s ? ROTULO_STATUS[s].texto : '—');
  return (
    <Modal aberto aoFechar={aoFechar} largura="max-w-3xl" titulo="O que mudou neste processamento" subtitulo={`${formatarDataHora(execucao.criado_em)} · ${execucao.motivo}`}>
      <div className="max-h-[70vh] overflow-y-auto px-6 py-4">
        <Erro>{erro}</Erro>
        {lista === null ? <p className="text-sm text-slate-400">Carregando…</p> : (
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 uppercase"><tr><th className="py-1.5">Venda/registro</th><th>Antes</th><th>Depois</th><th>Motivo</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {lista.map((m) => (
                <tr key={m.id}><td className="py-1.5 pr-3 font-mono text-xs">{m.chave}</td><td className="pr-3">{rot(m.status_anterior)}</td>
                  <td className="pr-3 font-medium">{rot(m.status_novo)}</td><td className="text-xs text-slate-600">{m.motivo}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </Modal>
  );
}
