import { useEffect, useState, type ReactNode } from 'react';
import { Botao, Erro, Etiqueta, Modal } from './ui';
import { EtiquetaStatus, ROTULO_ERRO, ROTULO_ORIGEM, corDoStatus } from './status';
import { fontesDoResultado, type ResultadoSalvo } from '../lib/manipulados/conciliacao/api';
import { formatarCentavos, formatarCompetencia, formatarData, formatarDataHora } from '../lib/format';
import type { Pendencia } from '../lib/manipulados/gestao/api';
import { TIPOS_BAIXA } from '../lib/manipulados/gestao/pendencias';

/**
 * Detalhe de uma venda, em ordem de importância:
 *  1. Conclusão (situação, veredito e valores) — o que o Financeiro precisa saber.
 *  2. Conferências — cada critério do motor, com ✓ / ✕ / ausente.
 *  3. Uma ficha por fonte — Plataforma, Linx e Floracell lado a lado.
 *  4. Detalhes técnicos — recolhidos, para quem for auditar.
 */

type Linha = Record<string, unknown>;
type Fontes = Awaited<ReturnType<typeof fontesDoResultado>>;
const vazio = (v: unknown) => v === null || v === undefined || v === '';
const texto = (v: unknown) => (vazio(v) ? null : String(v));
const dinheiro = (v: unknown) => (vazio(v) ? null : formatarCentavos(Number(v)));

const FAIXA = { sucesso: 'border-l-emerald-600', alerta: 'border-l-amber-600', perigo: 'border-l-red-600', neutro: 'border-l-slate-300', accent: 'border-l-marinho-700' };

// ------------------------------------------------------------------ 1. conclusão

export const tituloResultado = (r: ResultadoSalvo) =>
  r.venda ? `Venda ${r.venda}` : r.protocolo ? `Protocolo ${r.protocolo}` : 'Lançamento sem identificador';

/** Frase curta do veredito (o motivo principal, sem a parte técnica). */
const veredito = (r: ResultadoSalvo) => (r.motivos.find((m) => m !== 'Conciliado com aviso.') ?? r.motivos[0] ?? '').replace(/SaaS/g, 'plataforma');

export function ConclusaoResultado({ r }: { r: ResultadoSalvo }) {
  const cor = corDoStatus(r.status);
  const temDif = r.diferenca_centavos !== null;
  return (
    <section className={`grid gap-x-8 gap-y-4 rounded-lg border border-l-[3px] border-slate-200 bg-slate-100 px-6 py-5 md:grid-cols-[1fr_auto] ${FAIXA[cor]}`}>
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <EtiquetaStatus status={r.status} />
          {r.avisos?.length > 0 && <Etiqueta cor="ambar">Com aviso</Etiqueta>}
          {r.erro_operacional && <Etiqueta cor="vermelho">{ROTULO_ERRO[r.erro_operacional]}</Etiqueta>}
        </div>
        <p className="text-[0.95rem] leading-snug text-slate-900">{veredito(r)}</p>
        <p className="text-[0.78rem] text-slate-500">
          Origem: {ROTULO_ORIGEM[r.origem]}{r.filial && <> · Loja {r.filial}</>}{r.data_referencia && <> · {formatarData(r.data_referencia)}</>}
        </p>
      </div>
      <div className="flex items-end gap-8">
        <Valor rotulo="Linx" valor={formatarCentavos(r.valor_linx_centavos)} />
        <Valor rotulo="Floracell" valor={formatarCentavos(r.valor_floracell_centavos)} />
        {temDif && (
          <Valor rotulo="Diferença" valor={formatarCentavos(r.diferenca_centavos)}
            cor={r.diferenca_centavos === 0 ? 'text-emerald-700' : 'text-red-700'} />
        )}
      </div>
      {r.avisos?.length > 0 && (
        <ul className="space-y-1 md:col-span-2">
          {r.avisos.map((a) => <li key={a} className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[0.82rem] text-amber-800">{a}</li>)}
        </ul>
      )}
    </section>
  );
}

function Valor({ rotulo, valor, cor = 'text-slate-900' }: { rotulo: string; valor: string; cor?: string }) {
  return (
    <div className="text-right">
      <p className="text-[0.68rem] font-semibold tracking-[.08em] text-slate-500 uppercase">{rotulo}</p>
      <p className={`font-display text-[1.45rem] leading-tight font-black tracking-[-0.03em] tabular-nums ${cor}`}>{valor}</p>
    </div>
  );
}

// ------------------------------------------------------------------ 2. conferências

type EstadoConf = 'ok' | 'diverge' | 'ausente' | 'info';

const ESTILO_CONF: Record<EstadoConf, { caixa: string; icone: string; simbolo: string }> = {
  ok: { caixa: 'border-emerald-200 bg-emerald-50', icone: 'bg-emerald-600 text-white', simbolo: '✓' },
  diverge: { caixa: 'border-red-200 bg-red-50', icone: 'bg-red-600 text-white', simbolo: '✕' },
  ausente: { caixa: 'border-amber-200 bg-amber-50', icone: 'bg-amber-600 text-white', simbolo: '?' },
  info: { caixa: 'border-slate-200 bg-white', icone: 'bg-slate-300 text-white', simbolo: '–' },
};

function comparar(a: string | null, b: string | null, divergente: boolean): EstadoConf {
  if (divergente) return 'diverge';
  if (a === null && b === null) return 'info';
  if (a === null || b === null) return 'ausente';
  return a === b ? 'ok' : 'diverge';
}

function Conferencias({ r, f }: { r: ResultadoSalvo; f: Fontes }) {
  const L = f.linx, F = f.floracell, P = f.pedidos;
  const div = new Set(r.campos_divergentes);
  const vendaLinx = L.length ? r.chave_comparacao : null;
  const vendaFlora = texto(F[0]?.venda);
  const lojaLinx = texto(L[0]?.cd_filial), lojaFlora = texto(F[0]?.filial_convenio);
  const valorLinx = L.length ? String(r.valor_linx_centavos) : null, valorFlora = texto(F[0]?.valor_liquido_centavos);

  const itens: { rotulo: string; estado: EstadoConf; detalhe: string }[] = [
    { rotulo: 'Nº da venda', estado: comparar(vendaLinx, vendaFlora, false), detalhe: vendaLinx && vendaFlora ? (vendaLinx === vendaFlora ? vendaLinx : `${vendaLinx} × ${vendaFlora}`) : `falta no ${vendaLinx ? 'Floracell' : 'Linx'}` },
    { rotulo: 'Loja', estado: comparar(lojaLinx, lojaFlora, div.has('filial')), detalhe: lojaLinx && lojaFlora ? (lojaLinx === lojaFlora ? `Loja ${lojaLinx}` : `${lojaLinx} × ${lojaFlora}`) : '—' },
    { rotulo: 'Valor', estado: comparar(valorLinx, valorFlora, div.has('valor')), detalhe: r.diferenca_centavos === null ? '—' : r.diferenca_centavos === 0 ? 'mesmo valor' : `diferença ${formatarCentavos(r.diferenca_centavos)}` },
    { rotulo: 'Mês', estado: comparar(r.competencia_linx, r.competencia_floracell, false), detalhe: r.competencia_linx && r.competencia_floracell && r.competencia_linx !== r.competencia_floracell
      ? `${formatarCompetencia(r.competencia_linx)} × ${formatarCompetencia(r.competencia_floracell)}` : formatarCompetencia(r.competencia_linx ?? r.competencia_floracell ?? '') || '—' },
    { rotulo: 'Pedido na plataforma', estado: P.length ? 'ok' : 'info', detalhe: P.length ? (P[0].canal === 'SITE' ? 'pedido do site' : 'pedido por telefone') : 'sem pedido' },
  ];
  // Mês diferente é aviso (conciliado com aviso), não erro.
  const mes = itens[3];
  if (mes.estado === 'diverge') mes.estado = 'ausente';

  return (
    <div className="grid gap-2.5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
      {itens.map((i) => (
        <div key={i.rotulo} className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 ${ESTILO_CONF[i.estado].caixa}`}>
          <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[0.7rem] font-bold ${ESTILO_CONF[i.estado].icone}`}>{ESTILO_CONF[i.estado].simbolo}</span>
          <span className="min-w-0">
            <span className="block text-[0.8rem] font-semibold text-slate-900">{i.rotulo}</span>
            <span className="block truncate text-[0.75rem] text-slate-600" title={i.detalhe}>{i.detalhe}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ 3. fichas por fonte

function Ficha({ titulo, subtitulo, vazioTexto, campos, destaque }: {
  titulo: string; subtitulo?: string | null; vazioTexto: string; destaque?: Set<string>;
  campos: { chave: string; rotulo: string; valor: string | null; principal?: boolean; mono?: boolean }[] | null;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <span className="font-display text-[0.88rem] font-bold text-slate-900">{titulo}</span>
        {campos ? <Etiqueta cor="verde">encontrado</Etiqueta> : <Etiqueta>não encontrado</Etiqueta>}
      </div>
      {!campos ? (
        <p className="flex flex-1 items-center justify-center px-4 py-8 text-center text-[0.8rem] text-slate-500">{vazioTexto}</p>
      ) : (
        <dl className="divide-y divide-slate-100 px-4 py-1">
          {subtitulo && <p className="py-2 text-[0.78rem] text-slate-500">{subtitulo}</p>}
          {campos.filter((c) => c.valor !== null || c.principal).map((c) => (
            <div key={c.chave} className={`flex items-baseline justify-between gap-3 py-2 ${destaque?.has(c.chave) ? '-mx-4 bg-red-50 px-4' : ''}`}>
              <dt className={`text-[0.75rem] ${destaque?.has(c.chave) ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{c.rotulo}</dt>
              <dd className={`truncate text-right ${c.principal ? 'font-display text-[1rem] font-bold' : 'text-[0.82rem]'} ${c.mono ? 'font-mono' : ''}
                ${destaque?.has(c.chave) ? 'text-red-700' : 'text-slate-900'}`} title={c.valor ?? ''}>{c.valor ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function Fichas({ r, f }: { r: ResultadoSalvo; f: Fontes }) {
  const div = new Set(r.campos_divergentes);
  const p = f.pedidos[0] as Linha | undefined;
  const l = f.linx[0] as Linha | undefined;
  const fl = f.floracell[0] as Linha | undefined;
  const destaque = new Set<string>([...(div.has('valor') ? ['valor'] : []), ...(div.has('filial') ? ['loja'] : [])]);
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Ficha titulo="Plataforma" vazioTexto="Sem pedido na plataforma para esta venda."
        campos={p ? [
          { chave: 'protocolo', rotulo: 'Protocolo do site', valor: texto(p.protocolo_site), mono: true },
          { chave: 'venda', rotulo: 'Nº da venda', valor: texto(p.numero_venda), mono: true },
          { chave: 'loja', rotulo: 'Loja', valor: texto(p.filial) },
          { chave: 'cliente', rotulo: 'Cliente', valor: texto(p.cliente) },
          { chave: 'data', rotulo: 'Data', valor: p.data_pedido ? formatarData(String(p.data_pedido)) : null },
          { chave: 'valor', rotulo: 'Valor', valor: dinheiro(p.valor_centavos), principal: true },
        ] : null} />
      <Ficha titulo="Linx" destaque={destaque}
        subtitulo={f.linx.length > 1 ? `${f.linx.length} lançamentos somados` : null}
        vazioTexto="Venda não encontrada no Linx."
        campos={l ? [
          { chave: 'protocolo', rotulo: 'Protocolo digitado', valor: texto(l.protocolo_original) ?? '(vazio)', mono: true },
          { chave: 'venda', rotulo: 'Nº da venda', valor: r.chave_comparacao, mono: true },
          { chave: 'cupom', rotulo: 'Cupom', valor: f.linx.map((x) => texto(x.nr_ecf)).filter(Boolean).join(', ') || null, mono: true },
          { chave: 'loja', rotulo: 'Loja', valor: texto(l.cd_filial) },
          { chave: 'valor', rotulo: 'Valor (Vlr_it)', valor: formatarCentavos(r.valor_linx_centavos), principal: true },
        ] : null} />
      <Ficha titulo="Floracell" destaque={destaque} vazioTexto="Venda não encontrada na Floracell."
        campos={fl ? [
          { chave: 'venda', rotulo: 'Nº da venda', valor: texto(fl.venda_original), mono: true },
          { chave: 'cliente', rotulo: 'Cliente', valor: texto(fl.cliente_original) },
          { chave: 'loja', rotulo: 'Loja', valor: texto(fl.filial_convenio) },
          { chave: 'emissao', rotulo: 'Emissão', valor: fl.emissao ? formatarData(String(fl.emissao)) : null },
          { chave: 'bruto', rotulo: 'Valor bruto', valor: dinheiro(fl.valor_bruto_centavos) },
          { chave: 'total', rotulo: 'Total líquido', valor: dinheiro(fl.valor_total_liquido_centavos) },
          { chave: 'valor', rotulo: 'Valor líquido', valor: dinheiro(fl.valor_liquido_centavos), principal: true },
        ] : null} />
    </div>
  );
}

// ------------------------------------------------------------------ 4. técnico e sugestões

function Sugestoes({ r, f }: { r: ResultadoSalvo; f: Fontes }) {
  if (!r.sugestoes.length) return null;
  return (
    <Bloco titulo="Possíveis correspondências" apoio="Só sugestão: nada é conciliado automaticamente por aqui.">
      <ul className="space-y-1.5">
        {r.sugestoes.map((s) => {
          const reg = f.sugestoes.find((x) => x.id === s.registro_id);
          return (
            <li key={s.registro_id} className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[0.82rem] text-slate-800">
              {s.motivo}
              {reg && <span className="mt-0.5 block text-[0.75rem] text-slate-500">{s.fonte === 'LINX'
                ? `Linx · loja ${texto(reg.cd_filial)} · cupom ${texto(reg.nr_ecf)} · ${dinheiro(reg.valor_centavos) ?? '—'}`
                : `Floracell · venda ${texto(reg.venda)} · ${dinheiro(reg.valor_liquido_centavos) ?? '—'}`}</span>}
            </li>
          );
        })}
      </ul>
    </Bloco>
  );
}

function Tecnico({ r, f }: { r: ResultadoSalvo; f: Fontes }) {
  return (
    <details className="group rounded-lg border border-slate-200 bg-white">
      <summary className="cursor-pointer list-none px-4 py-2.5 text-[0.78rem] font-semibold text-slate-600 select-none hover:text-marinho-700">
        <span className="inline-block transition-transform group-open:rotate-90">›</span> Detalhes técnicos
      </summary>
      <ul className="space-y-1 border-t border-slate-200 px-4 py-3 text-[0.78rem] text-slate-600">
        {r.observacoes.map((o) => <li key={o}>{o}</li>)}
        {f.linx.map((l) => <li key={String(l.id)}>Linx: linha {texto(l.linha_origem)} do arquivo, protocolo como veio <code className="font-mono">{texto(l.protocolo_original) ?? '(vazio)'}</code></li>)}
        {f.floracell.map((x) => <li key={String(x.id)}>Floracell: linha {texto(x.linha_origem)} do arquivo, venda como veio <code className="font-mono">{texto(x.venda_original)}</code></li>)}
        <li>Chave do resultado: <code className="font-mono">{r.chave}</code> · etapa {r.etapa.toLowerCase()}</li>
      </ul>
    </details>
  );
}

// ------------------------------------------------------------------ composição

/** Conferências + fichas das três fontes + sugestões + técnico (usado também no tratamento de pendência). */
export function TresFontes({ resultado: r }: { resultado: ResultadoSalvo }) {
  const [fontes, setFontes] = useState<Fontes | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { fontesDoResultado(r).then(setFontes).catch((e: unknown) => setErro((e as Error).message)); }, [r]);
  if (erro) return <Erro>{erro}</Erro>;
  if (!fontes) return <p className="text-[0.82rem] text-slate-400">Carregando as três fontes…</p>;
  return (
    <div className="space-y-5">
      <Bloco titulo="Conferências"><Conferencias r={r} f={fontes} /></Bloco>
      <Bloco titulo="Fontes"><Fichas r={r} f={fontes} /></Bloco>
      <Sugestoes r={r} f={fontes} />
      <Tecnico r={r} f={fontes} />
    </div>
  );
}

/** Mantido para o tratamento de pendência: agora é a conclusão. */
export const MotivoResultado = ConclusaoResultado;

export function CabecalhoResultado({ r }: { r: ResultadoSalvo }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <EtiquetaStatus status={r.status} />
      {r.avisos?.length > 0 && <Etiqueta cor="ambar">Com aviso</Etiqueta>}
      {r.filial && <span>Loja {r.filial}</span>}
    </span>
  );
}

/** Situação da pendência desta venda: em aberto, justificada (baixa), resolvida ou sumida do arquivo. */
export function QuadroPendencia({ p, aoTratar }: { p: Pendencia; aoTratar?: () => void }) {
  const tipo = p.resolucao_tipo === 'AUTOMATICA' ? 'Resolvida no reprocessamento' : TIPOS_BAIXA.find((t) => t.tipo === p.resolucao_tipo)?.rotulo ?? p.resolucao_tipo;
  const estilo = {
    BAIXADA: { caixa: 'border-marinho-200 bg-marinho-50', titulo: `Justificada — ${tipo}`, cor: 'text-marinho-700' },
    RESOLVIDA: { caixa: 'border-emerald-200 bg-emerald-50', titulo: tipo ?? 'Resolvida', cor: 'text-emerald-700' },
    A_CONFIRMAR: { caixa: 'border-amber-200 bg-amber-50', titulo: 'Registro sumiu do arquivo — conferir', cor: 'text-amber-700' },
    ABERTA: { caixa: 'border-slate-200 bg-white', titulo: 'Pendência em aberto', cor: 'text-red-700' },
    EM_ANALISE: { caixa: 'border-slate-200 bg-white', titulo: 'Pendência em análise', cor: 'text-amber-700' },
  }[p.situacao];
  return (
    <section className={`flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3 ${estilo.caixa}`}>
      <div className="min-w-0 space-y-0.5 text-[0.82rem]">
        <p className={`font-semibold ${estilo.cor}`}>{estilo.titulo}</p>
        {p.situacao === 'BAIXADA' && <>
          {p.resolucao_motivo && <p className="text-slate-800">Motivo: {p.resolucao_motivo}</p>}
          {p.resolucao_justificativa && <p className="text-slate-600">“{p.resolucao_justificativa}”</p>}
          {p.resolvida_em && <p className="text-[0.75rem] text-slate-500">Baixada em {formatarDataHora(p.resolvida_em)} · a conciliação continua mostrando o fato (valores não batem).</p>}
        </>}
        {(p.situacao === 'ABERTA' || p.situacao === 'EM_ANALISE') && (
          <p className="text-slate-600">Identificada em {formatarDataHora(p.aberta_em)}{p.responsavel && <> · responsável: {p.responsavel}</>}{p.proxima_acao && <> · próxima ação: {p.proxima_acao}</>}</p>
        )}
        {p.situacao === 'A_CONFIRMAR' && <p className="text-slate-600">{p.motivo}</p>}
      </div>
      {aoTratar && <Botao variante={p.situacao === 'BAIXADA' || p.situacao === 'RESOLVIDA' ? 'secundario' : 'primario'} tamanho="pequeno" onClick={aoTratar}>
        {p.situacao === 'BAIXADA' || p.situacao === 'RESOLVIDA' ? 'Ver tratamento' : 'Tratar pendência'}</Botao>}
    </section>
  );
}

export function DetalheResultado({ resultado: r, pendencia, aoFechar, aoTratar }: {
  resultado: ResultadoSalvo; pendencia?: Pendencia | null; aoFechar: () => void; aoTratar?: () => void;
}) {
  return (
    <Modal aberto aoFechar={aoFechar} largura="max-w-5xl" titulo={tituloResultado(r)}>
      <div className="max-h-[78vh] space-y-5 overflow-y-auto px-6 pb-6">
        <ConclusaoResultado r={r} />
        {pendencia && <QuadroPendencia p={pendencia} aoTratar={aoTratar} />}
        <TresFontes resultado={r} />
        {!pendencia && aoTratar && r.status !== 'CONCILIADO' && r.status !== 'AGUARDANDO_ARQUIVO' && (
          <div className="flex justify-end border-t border-slate-200 pt-4">
            <Botao variante="primario" onClick={aoTratar}>Tratar pendência</Botao>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function Bloco({ titulo, apoio, children }: { titulo: string; apoio?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-[0.68rem] font-semibold tracking-[.08em] text-slate-500 uppercase">{titulo}</h3>
        {apoio && <span className="text-[0.75rem] text-slate-400">{apoio}</span>}
      </div>
      {children}
    </section>
  );
}
