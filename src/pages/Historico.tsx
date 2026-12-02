import { useEffect, useMemo, useState } from 'react';
import { Entrada, Etiqueta } from '../components/ui';
import { listarEventos, type Evento } from '../lib/manipulados/gestao/api';
import { baixarArquivo, montarSecao, paraXlsx, TIPO_XLSX } from '../lib/manipulados/gestao/exportar';
import { Botao, CABECALHO_TABELA, CELULA_TABELA, Cabecalho, Cartao, Erro, Modal, Selecao, Campo, Vazio } from '../components/ui';
import { EtiquetaLote, ListaOcorrencias } from '../components/comum';
import { linkDoOriginal, listarErros, listarLotes, type ErroImportacao, type Lote } from '../lib/manipulados/api';
import type { Fonte } from '../lib/manipulados/tipos';
import { formatarBytes, formatarCompetencia, formatarDataHora, inteiro } from '../lib/format';

export function Importacoes() {
  const [fonte, setFonte] = useState<Fonte | ''>('');
  const [lotes, setLotes] = useState<Lote[] | null>(null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState<Lote | null>(null);

  useEffect(() => {
    let vivo = true;
    setLotes(null);
    listarLotes(fonte ? { fonte } : {})
      .then((l) => { if (vivo) { setLotes(l); setErro(''); } })
      .catch((e: unknown) => vivo && setErro((e as Error).message));
    return () => { vivo = false; };
  }, [fonte]);

  async function baixar(l: Lote) {
    try {
      if (!l.mani_arquivos) return;
      window.open(await linkDoOriginal(l.mani_arquivos.storage_path), '_blank', 'noopener');
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Importações"
        descricao="Todas as versões ficam guardadas."
        acao={
          <Campo rotulo="Fonte">
            <Selecao value={fonte} onChange={(e) => setFonte(e.target.value as Fonte | '')}>
              <option value="">Todas</option>
              <option value="LINX">Linx</option>
              <option value="FLORACELL">Floracell</option>
            </Selecao>
          </Campo>
        }
      />
      <Erro>{erro}</Erro>
      <Cartao>
        {lotes === null ? <p className="px-5 py-8 text-sm text-slate-400">Carregando…</p> : lotes.length === 0 ? (
          <Vazio titulo="Nenhuma importação ainda" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white">
                <tr>
                  <th className={CABECALHO_TABELA}>Quando</th>
                  <th className={CABECALHO_TABELA}>Fonte</th>
                  <th className={CABECALHO_TABELA}>Período</th>
                  <th className={CABECALHO_TABELA}>Versão</th>
                  <th className={CABECALHO_TABELA}>Arquivo</th>
                  <th className={`${CABECALHO_TABELA} text-right`}>Registros</th>
                  <th className={`${CABECALHO_TABELA} text-right`}>Inválidos</th>
                  <th className={CABECALHO_TABELA}>Situação</th>
                  <th className={CABECALHO_TABELA} />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lotes.map((l) => (
                  <tr key={l.id} className={l.status === 'SUBSTITUIDO' ? 'text-slate-400' : ''}>
                    <td className={CELULA_TABELA}>{formatarDataHora(l.criado_em)}</td>
                    <td className={CELULA_TABELA}>{l.fonte === 'LINX' ? 'Linx' : 'Floracell'}</td>
                    <td className={CELULA_TABELA}>{formatarCompetencia(l.competencia)}</td>
                    <td className={CELULA_TABELA}>v{l.versao}</td>
                    <td className={`${CELULA_TABELA} max-w-56 truncate`} title={l.mani_arquivos?.sha256}>
                      {l.mani_arquivos?.nome_arquivo} {l.mani_arquivos && <span className="text-xs text-slate-400">({formatarBytes(l.mani_arquivos.tamanho_bytes)})</span>}
                    </td>
                    <td className={`${CELULA_TABELA} text-right tabular-nums`}>{inteiro(l.total_linhas)}</td>
                    <td className={`${CELULA_TABELA} text-right tabular-nums`}>{inteiro(l.linhas_invalidas)}</td>
                    <td className={CELULA_TABELA}><EtiquetaLote status={l.status} /></td>
                    <td className={`${CELULA_TABELA} whitespace-nowrap text-right`}>
                      <Botao tamanho="pequeno" variante="fantasma" onClick={() => setAberto(l)}>Validação</Botao>
                      <Botao tamanho="pequeno" variante="fantasma" onClick={() => void baixar(l)}>Original</Botao>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {aberto && <DetalheLote lote={aberto} aoFechar={() => setAberto(null)} />}
    </div>
  );
}

function DetalheLote({ lote, aoFechar }: { lote: Lote; aoFechar: () => void }) {
  const [erros, setErros] = useState<ErroImportacao[] | null>(null);
  const [falha, setFalha] = useState('');
  useEffect(() => {
    listarErros(lote.id).then(setErros).catch((e: unknown) => setFalha((e as Error).message));
  }, [lote.id]);
  return (
    <Modal aberto aoFechar={aoFechar} largura="max-w-3xl" titulo={`Validação — ${lote.fonte === 'LINX' ? 'Linx' : 'Floracell'} v${lote.versao}`}
      subtitulo={`${lote.mani_arquivos?.nome_arquivo ?? ''} · layout ${lote.layout_versao} · aba ${lote.aba ?? '—'}`}>
      <div className="max-h-[70vh] space-y-3 overflow-y-auto px-6 py-5">
        <Erro>{falha}</Erro>
        <p className="text-sm text-slate-600">
          {inteiro(lote.total_linhas)} registros · {inteiro(lote.linhas_validas)} válidos · {inteiro(lote.linhas_invalidas)} inválidos ·
          {' '}{inteiro(lote.linhas_vazias)} linhas vazias · {inteiro(lote.possiveis_duplicidades)} possíveis duplicidades
        </p>
        {erros === null ? <p className="text-sm text-slate-400">Carregando…</p> : <ListaOcorrencias ocorrencias={erros} limite={20} />}
      </div>
    </Modal>
  );
}

const TIPOS_EVENTO: Record<string, string> = {
  IMPORTACAO: 'Importação', PROCESSAMENTO: 'Processamento', PEDIDO_CADASTRADO: 'Pedido cadastrado', VINCULO_ALTERADO: 'Vínculo alterado',
  PENDENCIA_ABERTA: 'Pendência aberta', PENDENCIA_RESOLVIDA: 'Pendência resolvida', PENDENCIA_REABERTA: 'Reabertura de pendência',
  TRATATIVA: 'Tratativa', BAIXA_MANUAL: 'Baixa manual', FECHAMENTO: 'Fechamento', REABERTURA_PERIODO: 'Reabertura de período', REGRAS_ALTERADAS: 'Regras alteradas',
};

/** Trilha de auditoria: tudo o que aconteceu no módulo, imutável. */
export function Historico() {
  const [visao, setVisao] = useState<'eventos' | 'importacoes'>('eventos');
  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-slate-200">
        {([['eventos', 'Auditoria'], ['importacoes', 'Importações']] as const).map(([v, r]) => (
          <button key={v} onClick={() => setVisao(v)} className={`border-b-2 px-3 pb-2 text-sm font-medium ${visao === v ? 'border-marinho-700 text-marinho-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{r}</button>
        ))}
      </div>
      {visao === 'eventos' ? <Eventos /> : <Importacoes />}
    </div>
  );
}

export function Eventos() {
  const [tipo, setTipo] = useState('');
  const [ocultarAutomaticos, setOcultarAutomaticos] = useState(true);
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Evento[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let vivo = true; setLista(null);
    listarEventos({ tipo: tipo || undefined, limite: 1000 }).then((l) => vivo && setLista(l)).catch((e: unknown) => vivo && setErro((e as Error).message));
    return () => { vivo = false; };
  }, [tipo]);
  const visiveis = useMemo(() => {
    const b = busca.trim().toUpperCase();
    return (lista ?? []).filter((e) => (!ocultarAutomaticos || tipo || !['PENDENCIA_ABERTA', 'PENDENCIA_RESOLVIDA'].includes(e.tipo))
      && (!b || [e.chave, e.usuario_email, e.valor_anterior, e.valor_novo, e.justificativa].some((x) => (x ?? '').toUpperCase().includes(b))));
  }, [lista, busca, ocultarAutomaticos, tipo]);
  const exportar = () => baixarArquivo('auditoria-manipulados.xlsx', paraXlsx([montarSecao('Auditoria', visiveis, [
    { titulo: 'Data/hora', valor: (e) => new Date(e.criado_em).toLocaleString('pt-BR') }, { titulo: 'Usuário', valor: (e) => e.usuario_email ?? 'sistema' },
    { titulo: 'Ação', valor: (e) => TIPOS_EVENTO[e.tipo] ?? e.tipo }, { titulo: 'Mês', valor: (e) => e.competencia, tipo: 'data' },
    { titulo: 'Registro', valor: (e) => e.chave ?? e.entidade }, { titulo: 'Antes', valor: (e) => e.valor_anterior }, { titulo: 'Depois', valor: (e) => e.valor_novo },
    { titulo: 'Justificativa', valor: (e) => e.justificativa },
  ])]), TIPO_XLSX);
  return (
    <div className="space-y-4">
      <Cabecalho titulo="Auditoria" descricao="Tudo o que foi feito no módulo, por quem e quando."
        acao={<Botao variante="secundario" onClick={exportar} disabled={!visiveis.length}>Exportar Excel</Botao>} />
      <Erro>{erro}</Erro>
      <div className="flex flex-wrap items-end gap-3">
        <Campo rotulo="Ação"><Selecao value={tipo} onChange={(e) => setTipo(e.target.value)}><option value="">Todas</option>{Object.entries(TIPOS_EVENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao></Campo>
        <Campo rotulo="Buscar"><Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Venda, usuário, texto" className="w-56" /></Campo>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-600"><input type="checkbox" checked={ocultarAutomaticos} onChange={(e) => setOcultarAutomaticos(e.target.checked)} disabled={Boolean(tipo)} />Ocultar aberturas/resoluções automáticas</label>
        <p className="pb-2 text-sm text-slate-500">{inteiro(visiveis.length)} evento(s){lista && lista.length >= 1000 ? ' (últimos 1.000)' : ''}</p>
      </div>
      <Cartao>
        {lista === null ? <p className="px-5 py-8 text-sm text-slate-400">Carregando…</p> : visiveis.length === 0 ? <Vazio titulo="Nenhum evento" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white"><tr>
                <th className={CABECALHO_TABELA}>Quando</th><th className={CABECALHO_TABELA}>Usuário</th><th className={CABECALHO_TABELA}>Ação</th>
                <th className={CABECALHO_TABELA}>Registro</th><th className={CABECALHO_TABELA}>Antes</th><th className={CABECALHO_TABELA}>Depois</th><th className={CABECALHO_TABELA}>Justificativa</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {visiveis.slice(0, 500).map((e) => (
                  <tr key={e.id}>
                    <td className={`${CELULA_TABELA} whitespace-nowrap text-slate-500`}>{formatarDataHora(e.criado_em)}</td>
                    <td className={`${CELULA_TABELA} max-w-40 truncate`}>{e.usuario_email ?? 'sistema'}</td>
                    <td className={CELULA_TABELA}><Etiqueta cor={e.tipo === 'BAIXA_MANUAL' || e.tipo.startsWith('FECH') ? 'azul' : e.tipo.includes('REABERT') ? 'ambar' : 'cinza'}>{TIPOS_EVENTO[e.tipo] ?? e.tipo}</Etiqueta></td>
                    <td className={`${CELULA_TABELA} font-mono text-xs`}>{e.chave ?? (e.competencia ? formatarCompetencia(e.competencia) : '—')}</td>
                    <td className={`${CELULA_TABELA} max-w-48 truncate text-xs text-slate-500`} title={e.valor_anterior ?? ''}>{e.valor_anterior ?? '—'}</td>
                    <td className={`${CELULA_TABELA} max-w-48 truncate text-xs`} title={e.valor_novo ?? ''}>{e.valor_novo ?? '—'}</td>
                    <td className={`${CELULA_TABELA} max-w-64 truncate text-xs text-slate-600`} title={e.justificativa ?? ''}>{e.justificativa ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
    </div>
  );
}
