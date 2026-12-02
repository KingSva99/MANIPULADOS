import { useCallback, useEffect, useState } from 'react';
import { Botao, Campo, Entrada, Erro, Etiqueta, Modal, Selecao, AreaTexto } from './ui';
import { Bloco, MotivoResultado, TresFontes, tituloResultado } from './DetalheResultado';
import { usePapel } from './Papel';
import {
  baixarPendencia, emAberto, listarEventos, reabrirPendencia, registrarTratativa, resultadoPorId, tratativas,
  type Evento, type Pendencia, type Tratativa,
} from '../lib/manipulados/gestao/api';
import { baixaPermitida, JUSTIFICATIVA_MINIMA, ORIENTACAO, PODE, ROTULO_PAPEL, TIPOS_BAIXA, type TipoBaixa } from '../lib/manipulados/gestao/pendencias';
import { diasEmAberto } from '../lib/manipulados/gestao/indicadores';
import type { ResultadoSalvo } from '../lib/manipulados/conciliacao/api';
import { formatarCentavos, formatarDataHora } from '../lib/format';

export const ROTULO_SITUACAO: Record<Pendencia['situacao'], { texto: string; cor: string }> = {
  ABERTA: { texto: 'Aberta', cor: 'vermelho' },
  EM_ANALISE: { texto: 'Em análise', cor: 'ambar' },
  A_CONFIRMAR: { texto: 'Sumiu do arquivo', cor: 'ambar' },
  BAIXADA: { texto: 'Baixada', cor: 'azul' },
  RESOLVIDA: { texto: 'Resolvida', cor: 'verde' },
};

export const rotuloBaixa = (t: string | null) =>
  t === 'AUTOMATICA' ? 'Resolvida no reprocessamento' : TIPOS_BAIXA.find((x) => x.tipo === t)?.rotulo ?? t ?? '—';

export function TratarPendencia({ pendencia, aoFechar, aoMudar }: { pendencia: Pendencia; aoFechar: () => void; aoMudar: () => void }) {
  const papel = usePapel();
  const [p, setP] = useState(pendencia);
  const [resultado, setResultado] = useState<ResultadoSalvo | null>(null);
  const [historico, setHistorico] = useState<{ trat: Tratativa[]; ev: Evento[] } | null>(null);
  const [erro, setErro] = useState('');
  const [aba, setAba] = useState<'tratativa' | 'baixa' | 'reabrir'>('tratativa');

  const carregar = useCallback(async () => {
    try {
      const [r, trat, ev] = await Promise.all([
        p.resultado_id ? resultadoPorId(p.resultado_id) : Promise.resolve(null),
        tratativas(p.id), listarEventos({ entidadeId: p.id, limite: 200 }),
      ]);
      setResultado(r);
      setHistorico({ trat, ev });
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [p.id, p.resultado_id]);

  useEffect(() => { void carregar(); }, [carregar]);

  async function aposMudanca(nova: Partial<Pendencia>) {
    setP({ ...p, ...nova });
    await carregar();
    aoMudar();
  }

  const orient = ORIENTACAO[p.categoria];
  const aberta = emAberto(p.situacao);

  return (
    <Modal aberto aoFechar={aoFechar} largura="max-w-5xl"
      titulo={resultado ? tituloResultado(resultado) : (p.venda ? `Venda ${p.venda}` : p.protocolo ?? p.chave)}
      subtitulo={<span className="flex flex-wrap items-center gap-2">
        <Etiqueta cor={ROTULO_SITUACAO[p.situacao].cor}>Pendência {ROTULO_SITUACAO[p.situacao].texto.toLowerCase()}</Etiqueta>
        <span className="text-slate-500">{diasEmAberto(p.aberta_em, p.resolvida_em ?? new Date())} dia(s) {aberta ? 'em aberto' : 'até resolver'}</span>
      </span>}>
      <div className="max-h-[78vh] space-y-5 overflow-y-auto px-6 pb-6">
        <Erro>{erro}</Erro>

        {resultado ? <MotivoResultado r={resultado} /> : <p className="text-[0.9rem] text-slate-800">{p.motivo}</p>}

        {/* A pendência em si: quem cuida, o que vem depois, quanto está em jogo. */}
        <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <Fato rotulo="Valor envolvido" valor={formatarCentavos(p.valor_centavos)} />
          <Fato rotulo="Identificada em" valor={formatarDataHora(p.aberta_em)} />
          <Fato rotulo="Responsável" valor={p.responsavel ?? '—'} />
          <Fato rotulo="Próxima ação" valor={p.proxima_acao ?? '—'} />
        </div>
        {!aberta && (
          <div className="rounded-lg border border-marinho-200 bg-marinho-50 px-4 py-3 text-[0.85rem] text-slate-800">
            <strong>{rotuloBaixa(p.resolucao_tipo)}</strong>{p.resolucao_motivo && ` — ${p.resolucao_motivo}`}
            {p.resolucao_justificativa && <span className="mt-0.5 block text-slate-600">“{p.resolucao_justificativa}”</span>}
          </div>
        )}

        {resultado && <TresFontes resultado={resultado} />}

        {orient && (
          <Bloco titulo="O que fazer">
            <div className="grid gap-3 md:grid-cols-[1fr_1.2fr]">
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
                <p className="mb-1.5 text-[0.75rem] font-semibold text-slate-500">Possíveis causas</p>
                <ul className="list-disc space-y-0.5 pl-4 text-[0.82rem] text-slate-700">{orient.causas.map((c) => <li key={c}>{c}</li>)}</ul>
              </div>
              <div className="rounded-lg border border-marinho-200 bg-marinho-50 px-4 py-3">
                <p className="mb-1.5 text-[0.75rem] font-semibold text-marinho-700">Ação necessária</p>
                <p className="text-[0.85rem] text-slate-800">{orient.acao}</p>
              </div>
            </div>
          </Bloco>
        )}

        <Bloco titulo="Histórico">
          {!historico ? <p className="text-sm text-slate-400">Carregando…</p> : (
            <ol className="space-y-1.5 border-l-2 border-slate-100 pl-4 text-sm">
              {[
                ...historico.ev.map((e) => ({ quando: e.criado_em, quem: e.usuario_email, texto: `${e.tipo.replace(/_/g, ' ').toLowerCase()}${e.valor_anterior || e.valor_novo ? `: ${e.valor_anterior ?? '—'} → ${e.valor_novo ?? '—'}` : ''}`, just: e.justificativa })),
                ...historico.trat.map((t) => ({ quando: t.criado_em, quem: t.usuario_email,
                  texto: ['tratativa', t.responsavel && `responsável ${t.responsavel}`, t.proxima_acao && `próxima ação: ${t.proxima_acao}`, t.evidencia && `evidência: ${t.evidencia}`, t.observacoes && `obs.: ${t.observacoes}`].filter(Boolean).join(' · '),
                  just: t.justificativa })),
              ].sort((a, b) => a.quando.localeCompare(b.quando)).map((h, i) => (
                <li key={i}>
                  <span className="text-xs text-slate-400">{formatarDataHora(h.quando)} · {h.quem ?? 'sistema'}</span>
                  <span className="block text-slate-700">{h.texto}</span>
                  {h.just && <span className="block text-slate-500">“{h.just}”</span>}
                </li>
              ))}
            </ol>
          )}
        </Bloco>


        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex gap-1 border-b border-slate-100 px-3 pt-2">
            {(['tratativa', 'baixa', 'reabrir'] as const).filter((a) => (a === 'reabrir' ? p.situacao === 'BAIXADA' : aberta)).map((a) => (
              <button key={a} onClick={() => setAba(a)} className={`border-b-2 px-3 pb-2 text-sm font-medium ${aba === a ? 'border-marinho-700 text-marinho-800' : 'border-transparent text-slate-500'}`}>
                {a === 'tratativa' ? 'Registrar tratativa' : a === 'baixa' ? 'Baixa manual' : 'Reabrir pendência'}
              </button>
            ))}
          </div>
          <div className="p-4">
            {aberta && aba === 'tratativa' && <FormTratativa pendencia={p} papelOk={PODE.tratar(papel)} papel={papel} aoSalvar={aposMudanca} />}
            {aberta && aba === 'baixa' && <FormBaixa pendencia={p} papelOk={PODE.baixar(papel)} admin={papel === 'ADMIN'} papel={papel} aoSalvar={aposMudanca} />}
            {p.situacao === 'BAIXADA' && aba === 'reabrir' && <FormReabrir pendencia={p} papelOk={PODE.baixar(papel)} papel={papel} aoSalvar={aposMudanca} />}
            {p.situacao === 'RESOLVIDA' && <p className="text-sm text-emerald-700">Pendência resolvida: nada a fazer. Se voltar a aparecer num reprocessamento, ela é reaberta automaticamente.</p>}
            {p.situacao === 'BAIXADA' && aba !== 'reabrir' && <p className="text-sm text-slate-600">Pendência baixada. Use “Reabrir pendência” se a justificativa não se sustentar.</p>}
          </div>
        </section>
      </div>
    </Modal>
  );
}

function SemPermissao({ papel, acao }: { papel: string; acao: string }) {
  return <p className="text-sm text-amber-700">Seu papel ({ROTULO_PAPEL[papel as keyof typeof ROTULO_PAPEL] ?? papel}) não permite {acao}.</p>;
}

function FormTratativa({ pendencia, papelOk, papel, aoSalvar }: { pendencia: Pendencia; papelOk: boolean; papel: string; aoSalvar: (n: Partial<Pendencia>) => Promise<void> }) {
  const [f, setF] = useState({ justificativa: '', responsavel: pendencia.responsavel ?? '', evidencia: '', proxima_acao: pendencia.proxima_acao ?? '', observacoes: '' });
  const [erro, setErro] = useState(''); const [ok, setOk] = useState(false);
  if (!papelOk) return <SemPermissao papel={papel} acao="registrar tratativas" />;
  async function salvar() {
    setErro(''); setOk(true);
    try {
      await registrarTratativa(pendencia.id, f);
      await aoSalvar({ situacao: pendencia.situacao === 'ABERTA' ? 'EM_ANALISE' : pendencia.situacao, responsavel: f.responsavel || pendencia.responsavel, proxima_acao: f.proxima_acao || pendencia.proxima_acao });
      setF({ ...f, justificativa: '', evidencia: '', observacoes: '' });
    } catch (e) { setErro((e as Error).message); } finally { setOk(false); }
  }
  const m = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Campo rotulo="Justificativa" className="sm:col-span-2"><AreaTexto rows={2} value={f.justificativa} onChange={m('justificativa')} /></Campo>
      <Campo rotulo="Responsável pela resolução"><Entrada value={f.responsavel} onChange={m('responsavel')} placeholder="Nome ou loja" /></Campo>
      <Campo rotulo="Próxima ação"><Entrada value={f.proxima_acao} onChange={m('proxima_acao')} placeholder="Ex.: loja corrigir protocolo" /></Campo>
      <Campo rotulo="Evidência" dica="Número de chamado, e-mail, link do documento."><Entrada value={f.evidencia} onChange={m('evidencia')} /></Campo>
      <Campo rotulo="Observações"><Entrada value={f.observacoes} onChange={m('observacoes')} /></Campo>
      <div className="sm:col-span-2 flex items-center gap-3"><Botao variante="primario" onClick={() => void salvar()} disabled={ok}>Registrar</Botao><Erro>{erro}</Erro></div>
    </div>
  );
}

function FormBaixa({ pendencia, papelOk, admin, papel, aoSalvar }: { pendencia: Pendencia; papelOk: boolean; admin: boolean; papel: string; aoSalvar: (n: Partial<Pendencia>) => Promise<void> }) {
  const opcoes = TIPOS_BAIXA.filter((t) => baixaPermitida(pendencia.categoria, t.tipo) && (!t.soAdmin || admin));
  const [tipo, setTipo] = useState<TipoBaixa | ''>('');
  const [motivo, setMotivo] = useState(''); const [just, setJust] = useState('');
  const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false);
  if (!papelOk) return <SemPermissao papel={papel} acao="dar baixa (exige Financeiro ou Administrador)" />;
  const curta = just.trim().length < JUSTIFICATIVA_MINIMA;
  async function salvar() {
    if (!tipo) return setErro('Escolha o tipo de resolução.');
    if (!motivo.trim()) return setErro('Motivo obrigatório.');
    if (curta) return setErro(`Justificativa obrigatória (mínimo ${JUSTIFICATIVA_MINIMA} caracteres).`);
    setErro(''); setOcupado(true);
    try {
      await baixarPendencia(pendencia.id, tipo, motivo.trim(), just.trim());
      await aoSalvar({ situacao: 'BAIXADA', resolucao_tipo: tipo, resolucao_motivo: motivo.trim(), resolucao_justificativa: just.trim(), resolvida_em: new Date().toISOString() });
    } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">A baixa <strong>não altera a conciliação</strong> nem os arquivos: registra a decisão sobre a pendência, com seu nome, data e justificativa. Pode ser reaberta.</p>
      <Campo rotulo="Tipo de resolução">
        <Selecao value={tipo} onChange={(e) => setTipo(e.target.value as TipoBaixa)}>
          <option value="">Escolha…</option>
          {opcoes.map((o) => <option key={o.tipo} value={o.tipo}>{o.rotulo}</option>)}
        </Selecao>
      </Campo>
      {tipo && <p className="text-xs text-slate-500">{TIPOS_BAIXA.find((x) => x.tipo === tipo)?.descricao}</p>}
      <Campo rotulo="Motivo"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Resumo em poucas palavras" /></Campo>
      <Campo rotulo="Justificativa" dica={`${just.trim().length}/${JUSTIFICATIVA_MINIMA} caracteres mínimos`}>
        <AreaTexto rows={3} value={just} onChange={(e) => setJust(e.target.value)} placeholder="O que foi verificado, com quem, e por que a pendência pode ser encerrada." />
      </Campo>
      <div className="flex items-center gap-3"><Botao variante="primario" onClick={() => void salvar()} disabled={ocupado || !tipo || curta || !motivo.trim()}>Confirmar baixa</Botao><Erro>{erro}</Erro></div>
    </div>
  );
}

function FormReabrir({ pendencia, papelOk, papel, aoSalvar }: { pendencia: Pendencia; papelOk: boolean; papel: string; aoSalvar: (n: Partial<Pendencia>) => Promise<void> }) {
  const [just, setJust] = useState(''); const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false);
  if (!papelOk) return <SemPermissao papel={papel} acao="reabrir pendências" />;
  async function salvar() {
    setOcupado(true); setErro('');
    try {
      await reabrirPendencia(pendencia.id, just.trim());
      await aoSalvar({ situacao: 'ABERTA', resolucao_tipo: null, resolucao_motivo: null, resolucao_justificativa: null, resolvida_em: null });
    } catch (e) { setErro((e as Error).message); } finally { setOcupado(false); }
  }
  return (
    <div className="space-y-3">
      <Campo rotulo="Justificativa da reabertura"><AreaTexto rows={2} value={just} onChange={(e) => setJust(e.target.value)} /></Campo>
      <div className="flex items-center gap-3"><Botao variante="secundario" onClick={() => void salvar()} disabled={ocupado || just.trim().length < JUSTIFICATIVA_MINIMA}>Reabrir</Botao><Erro>{erro}</Erro></div>
    </div>
  );
}

function Fato({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
      <p className="text-[0.68rem] font-semibold tracking-[.08em] text-slate-500 uppercase">{rotulo}</p>
      <p className="mt-0.5 truncate text-[0.85rem] font-medium text-slate-900" title={valor}>{valor}</p>
    </div>
  );
}
