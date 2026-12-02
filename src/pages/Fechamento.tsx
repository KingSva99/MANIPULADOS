import { useCallback, useEffect, useState } from 'react';
import { AreaTexto, Botao, CABECALHO_TABELA, CELULA_TABELA, Cabecalho, Campo, Cartao, Erro, Etiqueta, TituloCartao } from '../components/ui';
import { Numero, SeletorCompetencia } from '../components/comum';
import { usePapel } from '../components/Papel';
import { fecharPeriodo, listarFechamentos, reabrirPeriodo, verificarFechamento, type Fechamento as F, type Verificacao } from '../lib/manipulados/gestao/api';
import { JUSTIFICATIVA_MINIMA, PODE, ROTULO_PAPEL } from '../lib/manipulados/gestao/pendencias';
import { reprocessar } from '../lib/manipulados/conciliacao/api';
import { formatarCentavos, formatarCompetencia, formatarDataHora, inteiro } from '../lib/format';

export function Fechamento({ competencia, aoMudarCompetencia }: { competencia: string; aoMudarCompetencia: (c: string) => void }) {
  const papel = usePapel();
  const [v, setV] = useState<Verificacao | null>(null);
  const [lista, setLista] = useState<F[]>([]);
  const [erro, setErro] = useState('');
  const [obs, setObs] = useState('');
  const [just, setJust] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [vv, ls] = await Promise.all([verificarFechamento(competencia), listarFechamentos(competencia)]);
      setV(vv); setLista(ls); setErro('');
    } catch (e) { setErro((e as Error).message); }
  }, [competencia]);
  useEffect(() => { setV(null); void carregar(); }, [carregar]);

  const atual = lista.find((f) => f.situacao === 'FECHADO') ?? null;
  const desatualizado = Boolean(v?.itens.some((i) => i.item.startsWith('Processamento posterior') && !i.ok));

  async function acao(fn: () => Promise<void>) {
    setOcupado(true); setErro('');
    try { await fn(); setObs(''); setJust(''); await carregar(); } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Fechamento" descricao="Fechado, o mês fica congelado: sem importação nem reprocessamento."
        acao={<SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />} />
      <Erro>{erro}</Erro>

      {v && !atual && (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <Cartao className="p-5">
            <TituloCartao titulo={`Verificação de ${formatarCompetencia(competencia)}`} descricao="Itens críticos precisam estar ok para fechar.">
              {/* Regra, pedido ou arquivo novo só aparecem aqui depois de reprocessar. */}
              <Botao variante={desatualizado ? 'primario' : 'secundario'} tamanho="pequeno" disabled={ocupado}
                onClick={() => void acao(async () => { await reprocessar(competencia, 'Manual (fechamento)'); })}>
                {ocupado ? 'Processando…' : 'Reprocessar agora'}
              </Botao>
            </TituloCartao>
            {desatualizado && <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[0.8rem] text-amber-800">Algo mudou depois do último processamento (arquivo, pedido ou regra). Reprocesse para atualizar a verificação.</p>}
            <ul className="mt-3 space-y-2">
              {v.itens.map((i) => (
                <li key={i.item} className="flex items-start gap-3 text-sm">
                  <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-xs font-bold ${i.ok ? 'bg-emerald-100 text-emerald-700' : i.critico ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{i.ok ? '✓' : i.critico ? '✕' : '!'}</span>
                  <span>
                    <span className={i.ok ? 'text-slate-700' : 'font-medium text-slate-900'}>{i.item}</span>
                    {!i.critico && <span className="ml-1 text-xs text-slate-400">(não impede)</span>}
                    {!i.ok && i.detalhe && <span className="block text-xs text-slate-500">{i.detalhe}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Cartao>
          <Cartao className="space-y-3 p-5">
            <TituloCartao titulo="Fechar" descricao={v.pode_fechar ? 'Tudo pronto para fechar.' : 'Resolva os itens críticos antes de fechar.'} />
            {!PODE.fechar(papel) ? <p className="text-sm text-amber-700">Seu papel ({ROTULO_PAPEL[papel]}) não fecha períodos: exige Financeiro ou Administrador.</p> : (
              <>
                <Campo rotulo="Observação (opcional)"><AreaTexto rows={2} value={obs} onChange={(e) => setObs(e.target.value)} /></Campo>
                <Botao variante="primario" disabled={!v.pode_fechar || ocupado} onClick={() => void acao(() => fecharPeriodo(competencia, obs))}>
                  Fechar {formatarCompetencia(competencia)}
                </Botao>
              </>
            )}
          </Cartao>
        </div>
      )}

      {atual && <Fotografia f={atual} />}
      {atual && (
        <Cartao className="space-y-3 p-5">
          <TituloCartao titulo="Reabrir período" descricao="A versão fechada fica preservada; um novo fechamento gera a versão seguinte." />
          {!PODE.reabrirPeriodo(papel) ? <p className="text-sm text-amber-700">Só o Administrador reabre períodos. Solicite a reabertura informando o motivo.</p> : (
            <>
              <Campo rotulo="Justificativa" dica={`Mínimo ${JUSTIFICATIVA_MINIMA} caracteres.`}><AreaTexto rows={2} value={just} onChange={(e) => setJust(e.target.value)} /></Campo>
              <Botao variante="secundario" disabled={ocupado || just.trim().length < JUSTIFICATIVA_MINIMA} onClick={() => void acao(() => reabrirPeriodo(competencia, just.trim()))}>Reabrir período</Botao>
            </>
          )}
        </Cartao>
      )}

      {lista.length > 0 && (
        <Cartao>
          <div className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-800">Versões de {formatarCompetencia(competencia)}</div>
          <table className="w-full text-left text-sm">
            <thead className="bg-white"><tr>
              <th className={CABECALHO_TABELA}>Versão</th><th className={CABECALHO_TABELA}>Fechado em</th><th className={CABECALHO_TABELA}>Situação</th>
              <th className={`${CABECALHO_TABELA} text-right`}>Conciliadas</th><th className={`${CABECALHO_TABELA} text-right`}>Pendências abertas</th><th className={CABECALHO_TABELA}>Reabertura</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {lista.map((f) => (
                <tr key={f.id}>
                  <td className={CELULA_TABELA}>v{f.versao}</td><td className={CELULA_TABELA}>{formatarDataHora(f.fechado_em)}</td>
                  <td className={CELULA_TABELA}><Etiqueta cor={f.situacao === 'FECHADO' ? 'azul' : 'cinza'}>{f.situacao === 'FECHADO' ? 'Fechado' : 'Reaberto'}</Etiqueta></td>
                  <td className={`${CELULA_TABELA} text-right tabular-nums`}>{inteiro(f.resumo.contagens?.CONCILIADO ?? 0)}</td>
                  <td className={`${CELULA_TABELA} text-right tabular-nums`}>{inteiro(Number(f.resumo.pendencias_abertas ?? 0))}</td>
                  <td className={`${CELULA_TABELA} text-xs text-slate-500`}>{f.reaberto_em ? `${formatarDataHora(f.reaberto_em)} — ${f.motivo_reabertura}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Cartao>
      )}
    </div>
  );
}

function Fotografia({ f }: { f: F }) {
  const r = f.resumo as Record<string, number> & { contagens: Record<string, number> };
  const c = r.contagens ?? {};
  const pend = Object.entries(c).filter(([k]) => k !== 'CONCILIADO' && k !== 'AGUARDANDO_ARQUIVO').reduce((s, [, n]) => s + n, 0);
  return (
    <Cartao className="space-y-4 p-5">
      <TituloCartao titulo={`Fechado — versão ${f.versao}`} descricao={`Em ${formatarDataHora(f.fechado_em)}${f.observacao ? ` · ${f.observacao}` : ''}`}><Etiqueta cor="azul">Fechado</Etiqueta></TituloCartao>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Numero rotulo="Registros Linx" valor={inteiro(r.registros_linx ?? 0)} />
        <Numero rotulo="Registros Floracell" valor={inteiro(r.registros_floracell ?? 0)} />
        <Numero rotulo="Pedidos da plataforma" valor={inteiro(r.pedidos_saas ?? 0)} />
        <Numero rotulo="Conciliado" valor={inteiro(c.CONCILIADO ?? 0)} cor="text-emerald-700" />
        <Numero rotulo="Pendente" valor={inteiro(pend)} cor={pend ? 'text-red-700' : undefined} />
        <Numero rotulo="Aguardando vínculo" valor={inteiro(c.PENDENTE_VINCULO_SAAS ?? 0)} />
        <Numero rotulo="Pendências baixadas" valor={inteiro(r.pendencias_baixadas ?? 0)} />
        <Numero rotulo="Valor conciliado" valor={formatarCentavos(r.valor_conciliado_centavos ?? 0)} />
      </div>
      <p className="text-xs text-slate-500">Divergências remanescentes: {inteiro(Number(r.pendencias_abertas ?? 0))} pendência(s) em aberto no fechamento, guardadas na fotografia com seu status.</p>
    </Cartao>
  );
}
