import { useCallback, useEffect, useMemo, useState } from 'react';
import { Botao, CABECALHO_TABELA, CELULA_TABELA, Cabecalho, Cartao, Entrada, Erro, Etiqueta, Selecao, Vazio } from '../components/ui';
import { BarraFiltros, GradeIndicadores, Indicador, Numero, SeletorCompetencia } from '../components/comum';
import { corDoStatus, ROTULO_ERRO, ROTULO_STATUS } from '../components/status';
import { ROTULO_SITUACAO, TratarPendencia, rotuloBaixa } from '../components/TratarPendencia';
import { listarPendencias, type Pendencia, emAberto } from '../lib/manipulados/gestao/api';
import { CATEGORIAS_PENDENCIA, diasEmAberto } from '../lib/manipulados/gestao/indicadores';
import { TabelaAgrupada, agruparPorLoja } from '../components/TabelaAgrupada';
import type { ErroOperacional, Status } from '../lib/manipulados/conciliacao/tipos';
import { formatarCentavos, formatarCompetencia, formatarDataHora, inteiro } from '../lib/format';

type Ordem = 'antigas' | 'recentes' | 'valor' | 'tipo';
const ERROS: ErroOperacional[] = ['PROTOCOLO_VAZIO', 'PROTOCOLO_NOME', 'PROTOCOLO_GENERICO', 'PROTOCOLO_IRREGULAR'];

export function Pendencias({ competencia, aoMudarCompetencia, filtroInicial }: {
  competencia: string; aoMudarCompetencia: (c: string) => void; filtroInicial?: { categoria?: string };
}) {
  const [lista, setLista] = useState<Pendencia[] | null>(null);
  const [erro, setErro] = useState('');
  const [visao, setVisao] = useState<'central' | 'lojas'>('central');
  const [categoria, setCategoria] = useState(filtroInicial?.categoria ?? '');
  const [situacao, setSituacao] = useState<'abertas' | Pendencia['situacao'] | ''>('abertas');
  const [filial, setFilial] = useState('');
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<Ordem>('antigas');
  const [abertos, setAbertos] = useState<Set<string>>(new Set());
  const [aberta, setAberta] = useState<Pendencia | null>(null);

  const carregar = useCallback(async () => {
    try { setLista(await listarPendencias(competencia)); setErro(''); } catch (e) { setErro((e as Error).message); }
  }, [competencia]);
  useEffect(() => { setLista(null); void carregar(); }, [carregar]);

  const filiais = useMemo(() => [...new Set((lista ?? []).map((p) => p.filial).filter((f): f is string => Boolean(f)))].sort((a, b) => Number(a) - Number(b)), [lista]);

  const filtradas = useMemo(() => {
    const b = busca.trim().toUpperCase().replace(/^#/, '');
    const xs = (lista ?? []).filter((p) =>
      (!categoria || p.categoria === categoria)
      && (!situacao || (situacao === 'abertas' ? emAberto(p.situacao) : p.situacao === situacao))
      && (!filial || p.filial === filial)
      && (!b || (p.venda ?? '').includes(b) || (p.protocolo ?? '').toUpperCase().includes(b) || (p.responsavel ?? '').toUpperCase().includes(b)));
    const ord: Record<Ordem, (a: Pendencia, b: Pendencia) => number> = {
      antigas: (a, z) => a.aberta_em.localeCompare(z.aberta_em),
      recentes: (a, z) => z.aberta_em.localeCompare(a.aberta_em),
      valor: (a, z) => (z.valor_centavos ?? 0) - (a.valor_centavos ?? 0),
      tipo: (a, z) => a.categoria.localeCompare(z.categoria) || a.aberta_em.localeCompare(z.aberta_em),
    };
    return xs.sort(ord[ordem]);
  }, [lista, categoria, situacao, filial, busca, ordem]);

  const abertas = (lista ?? []).filter((p) => emAberto(p.situacao));
  const grupos = useMemo(() => agruparPorLoja(filtradas, (p) => p.filial), [filtradas]);

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Pendências" descricao="Vendas que não fecharam."
        acao={<SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />} />
      <Erro>{erro}</Erro>

      <div className="flex gap-1 border-b border-slate-200">
        {([['central', 'Lista'], ['lojas', 'Erros por loja']] as const).map(([v, r]) => (
          <button key={v} onClick={() => setVisao(v)} className={`border-b-2 px-3 pb-2 text-sm font-medium ${visao === v ? 'border-marinho-700 text-marinho-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{r}</button>
        ))}
      </div>

      {lista === null ? <p className="text-sm text-slate-400">Carregando…</p> : lista.length === 0 ? (
        <Cartao><Vazio titulo={`Nenhuma pendência em ${formatarCompetencia(competencia)}`} descricao="As pendências aparecem depois do primeiro processamento da conciliação." /></Cartao>
      ) : visao === 'lojas' ? <ErrosPorLoja lista={lista} aoAbrir={setAberta} /> : (
        <>
          <GradeIndicadores minimo={140}>
            {[{ c: '', n: abertas.length, r: 'Em aberto' }, ...CATEGORIAS_PENDENCIA.map((c) => ({ c, n: abertas.filter((p) => p.categoria === c).length, r: ROTULO_STATUS[c].texto }))]
              .filter((x) => x.c === '' || x.n > 0).map((x) => (
                <Indicador key={x.c || 'todas'} compacto rotulo={x.r} valor={inteiro(x.n)} cor={corDoStatus(x.c as never)}
                  ativo={categoria === x.c} aoClicar={() => setCategoria(x.c)} />
              ))}
          </GradeIndicadores>

          <BarraFiltros>
            <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} className="min-w-[220px] flex-1" placeholder="Buscar venda, protocolo, responsável" aria-label="Buscar" />
            <Selecao value={situacao} onChange={(e) => setSituacao(e.target.value as typeof situacao)} aria-label="Situação">
              <option value="abertas">Em aberto</option><option value="A_CONFIRMAR">Sumiu do arquivo</option><option value="BAIXADA">Baixadas</option><option value="RESOLVIDA">Resolvidas</option><option value="">Todas as situações</option>
            </Selecao>
            <Selecao value={filial} onChange={(e) => setFilial(e.target.value)} aria-label="Loja"><option value="">Todas as lojas</option>{filiais.map((f) => <option key={f} value={f}>Loja {f}</option>)}</Selecao>
            <Selecao value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} aria-label="Ordenar">
              <option value="antigas">Mais antigas</option><option value="recentes">Mais recentes</option><option value="valor">Maior valor</option><option value="tipo">Por tipo</option>
            </Selecao>
            <span className="text-[0.8rem] text-slate-500">{inteiro(filtradas.length)} pendência(s) · {formatarCentavos(filtradas.reduce((s, p) => s + (p.valor_centavos ?? 0), 0))}</span>
            <div className="ml-auto flex gap-2">
              <Botao variante="secundario" onClick={() => setAbertos(new Set(grupos.map((g) => g.chave)))}>▼ Expandir todas</Botao>
              <Botao variante="secundario" onClick={() => setAbertos(new Set())}>▶ Recolher todas</Botao>
            </div>
          </BarraFiltros>

          {filtradas.length === 0 ? <Cartao><Vazio titulo="Nada com esses filtros" /></Cartao> : (
            <TabelaAgrupada
              grupos={grupos}
              abertos={busca.trim() ? new Set(grupos.map((g) => g.chave)) : abertos}
              aoAlternar={(k) => setAbertos((a) => { const n = new Set(a); if (n.has(k)) n.delete(k); else n.add(k); return n; })}
              aoClicar={setAberta}
              chaveItem={(p) => p.id}
              rotuloItens={(n) => `${inteiro(n)} pendência${n === 1 ? '' : 's'}`}
              colunas={[
                { titulo: 'Loja / venda', celula: (p) => <span className="font-mono text-slate-900">{p.venda ?? p.protocolo ?? <span className="font-sans text-slate-400">(sem protocolo)</span>}</span> },
                { titulo: 'Tipo', celula: (p) => (p.erro_operacional ? ROTULO_ERRO[p.erro_operacional as ErroOperacional] : ROTULO_STATUS[p.categoria as Status]?.texto),
                  resumo: (xs) => <span className="text-[0.78rem] font-medium text-slate-500">{resumoTipos(xs)}</span> },
                { titulo: 'Em aberto', direita: true, celula: (p) => { const d = diasEmAberto(p.aberta_em, p.resolvida_em ?? new Date()); return <span className={d > 30 ? 'font-medium text-red-700' : ''} title={`identificada em ${formatarDataHora(p.aberta_em)}`}>{d} d</span>; },
                  resumo: (xs) => <span className="text-[0.78rem] font-medium text-slate-500">até {Math.max(0, ...xs.map((p) => diasEmAberto(p.aberta_em, p.resolvida_em ?? new Date())))} d</span> },
                { titulo: 'Responsável', celula: (p) => p.responsavel ?? '—', classe: 'max-w-40 truncate' },
                { titulo: 'Situação', celula: (p) => <span title={p.resolucao_tipo ? rotuloBaixa(p.resolucao_tipo) : ''}><Etiqueta cor={ROTULO_SITUACAO[p.situacao].cor}>{ROTULO_SITUACAO[p.situacao].texto}</Etiqueta></span> },
                { titulo: 'Valor', direita: true, celula: (p) => formatarCentavos(p.valor_centavos), resumo: (xs) => formatarCentavos(xs.reduce((s, p) => s + (p.valor_centavos ?? 0), 0)) },
              ]}
            />
          )}
        </>
      )}
      {aberta && <TratarPendencia pendencia={aberta} aoFechar={() => setAberta(null)} aoMudar={() => void carregar()} />}
    </div>
  );
}

export function Paginacao({ pagina, paginas, aoMudar }: { pagina: number; paginas: number; aoMudar: (p: number) => void }) {
  if (paginas <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-2 border-t border-slate-100 px-4 py-3 text-sm">
      <Botao tamanho="pequeno" onClick={() => aoMudar(1)} disabled={pagina === 1}>«</Botao>
      <Botao tamanho="pequeno" onClick={() => aoMudar(pagina - 1)} disabled={pagina === 1}>Anterior</Botao>
      <span className="text-slate-600">Página {pagina} de {paginas}</span>
      <Botao tamanho="pequeno" onClick={() => aoMudar(pagina + 1)} disabled={pagina === paginas}>Próxima</Botao>
      <Botao tamanho="pequeno" onClick={() => aoMudar(paginas)} disabled={pagina === paginas}>»</Botao>
    </div>
  );
}

function ErrosPorLoja({ lista, aoAbrir }: { lista: Pendencia[]; aoAbrir: (p: Pendencia) => void }) {
  const erros = lista.filter((p) => p.erro_operacional && (emAberto(p.situacao)));
  const [filial, setFilial] = useState('');
  const porFilial = useMemo(() => {
    const m = new Map<string, Record<ErroOperacional, number> & { total: number; valor: number }>();
    for (const p of erros) {
      const f = p.filial ?? '—';
      const x = m.get(f) ?? { PROTOCOLO_VAZIO: 0, PROTOCOLO_NOME: 0, PROTOCOLO_GENERICO: 0, PROTOCOLO_IRREGULAR: 0, total: 0, valor: 0 };
      x[p.erro_operacional as ErroOperacional]++; x.total++; x.valor += p.valor_centavos ?? 0;
      m.set(f, x);
    }
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [erros]);
  const visiveis = erros.filter((p) => !filial || p.filial === filial);
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Vendas de manipulado lançadas no Linx sem protocolo válido. Sem protocolo não há como provar a venda na Floracell: isso não pode acontecer.</p>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <Numero rotulo="Lançamentos com erro" valor={inteiro(erros.length)} cor="text-red-700" />
        <Numero rotulo="Valor sem protocolo" valor={formatarCentavos(erros.reduce((s, p) => s + (p.valor_centavos ?? 0), 0))} cor="text-red-700" />
        {ERROS.map((t) => <Numero key={t} rotulo={ROTULO_ERRO[t]} valor={inteiro(erros.filter((p) => p.erro_operacional === t).length)} />)}
      </div>
      <Cartao>
        <table className="w-full text-left text-sm">
          <thead className="bg-white"><tr>
            <th className={CABECALHO_TABELA}>Loja</th>{ERROS.map((t) => <th key={t} className={`${CABECALHO_TABELA} text-right`}>{ROTULO_ERRO[t]}</th>)}
            <th className={`${CABECALHO_TABELA} text-right`}>Total</th><th className={`${CABECALHO_TABELA} text-right`}>Valor</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {porFilial.map(([f, x]) => (
              <tr key={f} onClick={() => setFilial(filial === f ? '' : f)} className={`cursor-pointer ${filial === f ? 'bg-marinho-50' : 'hover:bg-slate-50/80'}`}>
                <td className={`${CELULA_TABELA} font-medium`}>Loja {f}</td>
                {ERROS.map((t) => <td key={t} className={`${CELULA_TABELA} text-right tabular-nums ${x[t] ? '' : 'text-slate-300'}`}>{inteiro(x[t])}</td>)}
                <td className={`${CELULA_TABELA} text-right font-semibold tabular-nums text-red-700`}>{inteiro(x.total)}</td>
                <td className={`${CELULA_TABELA} text-right tabular-nums`}>{formatarCentavos(x.valor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Cartao>
      {filial && (
        <Cartao>
          <div className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-800">Loja {filial}: {inteiro(visiveis.length)} lançamento(s)</div>
          <table className="w-full text-left text-sm"><tbody className="divide-y divide-slate-100">
            {visiveis.slice(0, 300).map((p) => (
              <tr key={p.id} onClick={() => aoAbrir(p)} className="cursor-pointer hover:bg-slate-50/80">
                <td className={`${CELULA_TABELA} font-mono`}>{p.protocolo ?? <span className="text-slate-400">(vazio)</span>}</td>
                <td className={CELULA_TABELA}>{ROTULO_ERRO[p.erro_operacional as ErroOperacional]}</td>
                <td className={`${CELULA_TABELA} font-mono text-xs text-slate-500`}>cupom {p.chave.split(':')[2]}</td>
                <td className={`${CELULA_TABELA} text-right tabular-nums`}>{formatarCentavos(p.valor_centavos)}</td>
              </tr>
            ))}
          </tbody></table>
        </Cartao>
      )}
    </div>
  );
}

/** "509 sem protocolo · 23 valor" — os tipos mais frequentes da loja, em uma linha. */
function resumoTipos(xs: Pendencia[]): string {
  const m = new Map<string, number>();
  for (const p of xs) {
    const t = p.erro_operacional ? ROTULO_ERRO[p.erro_operacional as ErroOperacional] : ROTULO_STATUS[p.categoria as Status]?.texto ?? p.categoria;
    m.set(t, (m.get(t) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => `${n} ${t.toLowerCase()}`).join(' · ');
}
