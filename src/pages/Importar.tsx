import { IconeImportar } from '../components/Icones';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Botao, Cabecalho, Cartao, Erro, Etiqueta, TituloCartao } from '../components/ui';
import { EtiquetaSituacao, ListaOcorrencias, Numero, SeletorCompetencia, type SituacaoFonte } from '../components/comum';
import { prepararImportacao, type Preparacao } from '../lib/manipulados/importar';
import { confirmarImportacao, listarLotes, type Lote, type ResultadoConfirmacao } from '../lib/manipulados/api';
import { reprocessarAfetadas } from '../lib/manipulados/conciliacao/api';
import { usePapel } from '../components/Papel';
import { PODE, ROTULO_PAPEL } from '../lib/manipulados/gestao/pendencias';
import type { Fonte } from '../lib/manipulados/tipos';
import { formatarBytes, formatarCentavos, formatarCompetencia, formatarData, formatarDataHora, inteiro } from '../lib/format';

const NOMES: Record<Fonte, { titulo: string; descricao: string }> = {
  LINX: { titulo: 'Linx (ERP)', descricao: 'Relatório de protocolo de produtos manipulados — .xls exportado do Linx.' },
  FLORACELL: { titulo: 'Floracell', descricao: 'Relatório Excel mensal de vendas por convênio — .xlsx enviado pela Floracell.' },
};

export function Importar({ competencia, aoMudarCompetencia }: { competencia: string; aoMudarCompetencia: (c: string) => void }) {
  const papel = usePapel();
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [erro, setErro] = useState('');

  const recarregar = useCallback(async () => {
    try {
      setLotes(await listarLotes({ competencia }));
      setErro('');
    } catch (e) {
      setErro((e as Error).message);
    }
  }, [competencia]);

  useEffect(() => { void recarregar(); }, [recarregar]);

  return (
    <div className="space-y-5">
      <Cabecalho
        titulo="Importar arquivos"
        descricao="Envie o Linx e a Floracell do mês, confira e confirme."
        acao={<SeletorCompetencia valor={competencia} aoMudar={aoMudarCompetencia} />}
      />
      <Erro>{erro}</Erro>
      {!PODE.importar(papel) && <p className="rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 ring-1 ring-amber-100">Seu papel ({ROTULO_PAPEL[papel]}) pode consultar, mas não importar: importação é do Financeiro ou do Administrador.</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        {(['LINX', 'FLORACELL'] as Fonte[]).map((f) => (
          <CartaoFonte
            key={`${f}-${competencia}`}
            fonte={f}
            competencia={competencia}
            vigente={lotes.find((l) => l.fonte === f && l.status !== 'SUBSTITUIDO') ?? null}
            aoConfirmar={recarregar}
          />
        ))}
      </div>
    </div>
  );
}

function CartaoFonte({ fonte, competencia, vigente, aoConfirmar }: {
  fonte: Fonte; competencia: string; vigente: Lote | null; aoConfirmar: () => Promise<void>;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [prep, setPrep] = useState<Preparacao | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [lendo, setLendo] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState<ResultadoConfirmacao | null>(null);
  const [conciliacao, setConciliacao] = useState('');

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setErro(''); setResultado(null); setLendo(true);
    try {
      const b = new Uint8Array(await arquivo.arrayBuffer());
      setBytes(b);
      setPrep(await prepararImportacao(fonte, competencia, { nome: arquivo.name, bytes: b }));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setLendo(false);
      if (entrada.current) entrada.current.value = '';
    }
  }

  async function confirmar() {
    if (!prep?.ok || !bytes) return;
    setGravando(true); setErro('');
    try {
      const r = await confirmarImportacao(prep, bytes);
      setResultado(r);
      setPrep(null); setBytes(null);
      await aoConfirmar();
      await reconciliar(r.duplicado);
    } catch (e) {
      setErro(`Nada foi gravado. ${(e as Error).message}`);
    } finally {
      setGravando(false);
    }
  }

  /** Reprocessamento automático: a importação pode resolver pendências deste mês e dos vizinhos. */
  async function reconciliar(duplicado: boolean) {
    if (duplicado) return;
    setConciliacao('Reprocessando a conciliação…');
    try {
      const rs = await reprocessarAfetadas(competencia, `Importação ${fonte === 'LINX' ? 'Linx' : 'Floracell'}`);
      setConciliacao(rs.map((x) => `${formatarCompetencia(x.competencia)}: ${inteiro(x.contagens.CONCILIADO)} conciliadas de ${inteiro(Object.values(x.contagens).reduce((a, b) => a + b, 0))}${x.mudancas ? ` (${inteiro(x.mudancas)} mudança(s))` : ''}`).join(' · '));
    } catch (e) {
      setConciliacao(`Importação gravada, mas a conciliação não foi reprocessada: ${(e as Error).message}. Use Reprocessar na aba Conciliação.`);
    }
  }

  const situacao: SituacaoFonte = prep
    ? (!prep.ok || prep.leitura.bloqueante ? 'COM_ERROS' : 'AGUARDANDO_VALIDACAO')
    : vigente ? (vigente.status === 'COM_ERROS' ? 'COM_ERROS' : 'IMPORTADA') : 'NAO_IMPORTADA';

  const l = prep?.ok ? prep.leitura : null;
  const podeConfirmar = Boolean(prep?.ok && !prep.leitura.bloqueante && !gravando);

  return (
    <Cartao className="flex flex-col">
      <div className="border-b border-slate-100 px-5 py-4">
        <TituloCartao titulo={NOMES[fonte].titulo} descricao={NOMES[fonte].descricao}>
          <EtiquetaSituacao situacao={situacao} />
        </TituloCartao>
      </div>

      <div className="flex-1 space-y-4 px-5 py-4">
        {vigente && !prep && (
          <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-sm ring-1 ring-slate-100">
            <p className="font-medium text-slate-800">
              Versão {vigente.versao} vigente para {formatarCompetencia(competencia)}
            </p>
            <p className="text-slate-600">
              {vigente.mani_arquivos?.nome_arquivo} · {inteiro(vigente.total_linhas)} registros
              ({inteiro(vigente.linhas_invalidas)} inválidos) · {formatarDataHora(vigente.criado_em)}
            </p>
          </div>
        )}

        {resultado && (
          <div role="status" className={`rounded-lg px-3 py-2.5 text-sm ring-1 ${resultado.duplicado ? 'bg-amber-50 text-amber-800 ring-amber-200' : 'bg-emerald-50 text-emerald-800 ring-emerald-200'}`}>
            {resultado.duplicado
              ? 'Este arquivo já tinha sido importado (mesmo conteúdo). Nada foi duplicado — o lote existente foi mantido.'
              : `Importação gravada como versão ${resultado.versao}${resultado.substituiu ? '. A versão anterior foi marcada como substituída (não foi apagada).' : '.'}`}
          </div>
        )}

        {conciliacao && <p role="status" className="text-sm text-marinho-800">Conciliação — {conciliacao}</p>}

        <input
          ref={entrada}
          type="file"
          accept=".xls,.xlsx"
          className="hidden"
          onChange={(e) => void escolher(e.target.files?.[0])}
        />
        {/* Área de envio do Ledger (.dropzone): tracejada, clique ou arraste. */}
        {!prep && (
          <button type="button" onClick={() => entrada.current?.click()} disabled={lendo || gravando}
            onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
            onDragLeave={() => setArrastando(false)}
            onDrop={(e) => { e.preventDefault(); setArrastando(false); void escolher(e.dataTransfer.files?.[0]); }}
            className={`flex w-full flex-col items-center gap-2.5 rounded-lg border-2 border-dashed px-5 text-center transition-all
              ${vigente ? 'py-6' : 'py-10'} ${arrastando ? 'border-marinho-700 bg-marinho-50' : 'border-slate-300 hover:border-marinho-700 hover:bg-marinho-50'}`}>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-marinho-50 text-marinho-700"><IconeImportar /></span>
            <span className="font-display text-[0.95rem] font-bold text-slate-900">
              {lendo ? 'Lendo arquivo…' : vigente ? 'Enviar nova versão' : fonte === 'LINX' ? 'Vendas Linx (ERP)' : 'Relatório Floracell'}
            </span>
            <span className="text-[0.85rem] text-slate-500">Arraste ou <strong className="text-marinho-700">clique para selecionar</strong></span>
            <span className="text-[0.75rem] text-slate-400">{fonte === 'LINX' ? '.xls exportado do Linx' : '.xlsx enviado pela Floracell'}</span>
          </button>
        )}
        {prep && (
          <div className="flex items-center gap-3">
            <Botao variante="secundario" onClick={() => entrada.current?.click()} disabled={lendo || gravando}>Trocar arquivo</Botao>
            <Botao variante="fantasma" onClick={() => { setPrep(null); setBytes(null); }} disabled={gravando}>Descartar</Botao>
          </div>
        )}

        <Erro>{erro}</Erro>

        {prep && !prep.ok && <ListaOcorrencias ocorrencias={prep.ocorrencias} />}

        {prep?.ok && l && (
          <div className="space-y-4">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-slate-500">Arquivo</dt><dd className="truncate text-slate-800">{prep.arquivo.nome} ({formatarBytes(prep.arquivo.tamanho)})</dd>
              <dt className="text-slate-500">Formato</dt><dd className="text-slate-800">{prep.arquivo.rotuloFormato}</dd>
              <dt className="text-slate-500">Aba lida</dt><dd className="text-slate-800">{l.aba ?? '—'}
                {l.abas.length > 1 && <span className="text-slate-500"> ({l.abas.filter((a) => a.classificacao === 'IGNORADA').length} aba(s) ignorada(s))</span>}
              </dd>
              <dt className="text-slate-500">Período no arquivo</dt>
              <dd className="text-slate-800">
                {l.periodo_declarado ? `${formatarData(l.periodo_declarado.inicio)} a ${formatarData(l.periodo_declarado.fim)}` : 'não informado'}
                {l.periodo_observado && <span className="text-slate-500"> · datas dos registros: {formatarData(l.periodo_observado.inicio)} a {formatarData(l.periodo_observado.fim)}</span>}
              </dd>
              <dt className="text-slate-500">SHA-256</dt><dd className="truncate font-mono text-xs text-slate-500">{prep.arquivo.sha256}</dd>
            </dl>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Numero rotulo="Registros" valor={inteiro(l.contagem.total)} />
              <Numero rotulo="Válidos" valor={inteiro(l.contagem.validas)} cor="text-emerald-700" />
              <Numero rotulo="Inválidos" valor={inteiro(l.contagem.invalidas)} cor={l.contagem.invalidas ? 'text-red-700' : 'text-slate-900'} />
              <Numero rotulo="Vazias" valor={inteiro(l.contagem.vazias)} />
              <Numero rotulo="Duplicidades?" valor={inteiro(l.contagem.possiveis_duplicidades)} cor={l.contagem.possiveis_duplicidades ? 'text-amber-700' : 'text-slate-900'} />
            </div>

            <Somas fonte={fonte} metadados={l.metadados} />

            {l.abas.length > 1 && (
              <ul className="space-y-1 text-xs text-slate-600">
                {l.abas.map((a) => (
                  <li key={a.nome}><Etiqueta cor={a.classificacao === 'DETALHE' ? 'azul' : 'cinza'}>{a.classificacao === 'DETALHE' ? 'Detalhe' : 'Ignorada'}</Etiqueta> {a.nome} — {a.motivo}</li>
                ))}
              </ul>
            )}

            <ListaOcorrencias ocorrencias={l.ocorrencias} />
          </div>
        )}
      </div>

      {prep?.ok && (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <p className="text-xs text-slate-500">
            {prep.leitura.bloqueante
              ? 'Corrija os erros do arquivo antes de confirmar.'
              : vigente
                ? `Confirmar cria a versão ${vigente.versao + 1}; a atual fica guardada como substituída.`
                : 'Confirme para gravar o arquivo original e os registros.'}
          </p>
          <Botao variante="azul" onClick={() => void confirmar()} disabled={!podeConfirmar}>
            {gravando ? 'Gravando…' : `Confirmar ${inteiro(prep.leitura.contagem.total)} registros`}
          </Botao>
        </div>
      )}
    </Cartao>
  );
}

function Somas({ fonte, metadados }: { fonte: Fonte; metadados: Record<string, unknown> }) {
  const n = (k: string) => (typeof metadados[k] === 'number' ? (metadados[k] as number) : null);
  if (fonte === 'LINX') {
    const tot = metadados.totais_relatorio as { valor_centavos: number | null } | undefined;
    return (
      <p className="text-sm text-slate-600">
        Soma Vlr_it: <strong className="text-slate-800">{formatarCentavos(n('soma_valor_centavos'))}</strong>
        {tot && <> · linha "Totais" do relatório: {formatarCentavos(tot.valor_centavos)}</>}
      </p>
    );
  }
  return (
    <p className="text-sm text-slate-600">
      Bruto <strong className="text-slate-800">{formatarCentavos(n('soma_valor_bruto_centavos'))}</strong> ·
      Líquido <strong className="text-slate-800">{formatarCentavos(n('soma_valor_liquido_centavos'))}</strong> ·
      Total líquido <strong className="text-slate-800">{formatarCentavos(n('soma_valor_total_liquido_centavos'))}</strong>
      <span className="block text-xs text-slate-500">Os três valores são guardados separados — não são equivalentes.</span>
    </p>
  );
}
