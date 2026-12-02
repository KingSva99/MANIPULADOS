import { useEffect, useState, type ReactNode } from 'react';
import { Botao, Cabecalho, Campo, Cartao, Entrada, Erro, Selecao, TituloCartao } from '../components/ui';
import { usePapel } from '../components/Papel';
import { PODE } from '../lib/manipulados/gestao/pendencias';
import { carregarConfig, reprocessarMesesAbertos, salvarConfig } from '../lib/manipulados/conciliacao/api';
import { formatarCompetencia, inteiro } from '../lib/format';
import { CONFIG_PADRAO, type ConfigConciliacao } from '../lib/manipulados/conciliacao/tipos';
const SO_GESTOR = 'Só o Administrador altera as regras da conciliação.';

/**
 * Regras do motor definidas pelo Financeiro. Mudar uma regra muda a impressão
 * da entrada: o próximo processamento gera uma execução nova (a anterior fica).
 */
export function Regras() {
  const gerencia = PODE.configurar(usePapel());
  const [cfg, setCfg] = useState<ConfigConciliacao | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => { carregarConfig().then(setCfg).catch((e: unknown) => setErro((e as Error).message)); }, []);

  if (!cfg) return <div className="space-y-3"><Erro>{erro}</Erro><p className="text-sm text-slate-400">Carregando…</p></div>;
  const muda = <K extends keyof ConfigConciliacao>(k: K, v: ConfigConciliacao[K]) => { setCfg({ ...cfg, [k]: v }); setAviso(''); };

  async function salvar() {
    setSalvando(true); setErro('');
    try {
      await salvarConfig(cfg!);
      setAviso('Regras salvas. Reaplicando nos meses abertos…');
      const rs = await reprocessarMesesAbertos('Regras alteradas');
      setAviso(rs.length
        ? `Regras salvas e aplicadas: ${rs.map((r) => `${formatarCompetencia(r.competencia)} (${inteiro(r.contagens.CONCILIADO)} conciliadas, ${inteiro(r.contagens.AGUARDANDO_ARQUIVO)} aguardando arquivo)`).join(' · ')}.`
        : 'Regras salvas. Nenhum mês aberto para reaplicar.');
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Regras da conciliação" descricao="Definidas pelo Financeiro. Toda alteração fica registrada."
        acao={<Botao variante="primario" onClick={() => void salvar()} disabled={!gerencia || salvando} title={gerencia ? '' : SO_GESTOR}>
          {salvando ? 'Salvando…' : 'Salvar regras'}</Botao>} />
      <Erro>{erro}</Erro>
      {aviso && <div role="status" className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-100">{aviso}</div>}
      {!gerencia && <p className="text-sm text-amber-700">{SO_GESTOR}</p>}

      <fieldset disabled={!gerencia} className="grid gap-5 lg:grid-cols-2">
        <Cartao className="space-y-4 p-5">
          <TituloCartao titulo="Identificação (homologado em 25/11/2026)" />
          <Regra texto={'"#60205" é protocolo do site; o "#" é desconsiderado.'} />
          <Regra texto="Número no protocolo do Linx = número da VENDA da Floracell." />
          <Regra texto={'Letra no fim é irrelevante: "3357918-F" = 3357918.'} />
          <Regra texto="Sem tolerância de valor; a data não importa, só o mês." />
          <Regra texto="Vazio, nome, genérico ou irregular = erro operacional (aba Pendências)." />
          <Regra texto={'Filial "Kalug 001" da Floracell = filial 1 do Linx; filial diferente bloqueia.'} />
          <Linha rotulo="Ignorar texto junto ao número" dica={'"3373070-T-DAPHINE", "REQ 3359654C", "ORÇ 3364313" → só o número (homologado). Com dois números continua irregular.'}>
            <Sim valor={cfg.aceitar_sufixo_textual} aoMudar={(v) => muda('aceitar_sufixo_textual', v)} />
          </Linha>
          <Linha rotulo="Exigir pedido na plataforma" dica="Deixe desligado até a integração com a plataforma. Ligado: Linx × Floracell sem pedido na plataforma fica Pendente de vínculo.">
            <Sim valor={cfg.exigir_saas} aoMudar={(v) => muda('exigir_saas', v)} />
          </Linha>
          <Linha rotulo="Meses vizinhos procurados" dica="Para achar a venda em outro período. Com 1, outubro só fecha quando setembro e novembro estiverem importados.">
            <Selecao value={cfg.janela_meses} onChange={(e) => muda('janela_meses', Number(e.target.value))}>
              <option value={0}>Nenhum (só o mês)</option><option value={1}>1 mês antes e depois</option><option value={2}>2 meses</option>
            </Selecao>
          </Linha>
        </Cartao>

        <Cartao className="space-y-4 p-5">
          <TituloCartao titulo="Validação financeira" />
          <Linha rotulo="Valor da Floracell comparado" dica="Homologado: VALOR LIQUIDO. Comparado com o Vlr_it do Linx.">
            <Selecao value={cfg.campo_valor_floracell} onChange={(e) => muda('campo_valor_floracell', e.target.value as ConfigConciliacao['campo_valor_floracell'])}>
              <option value="valor_liquido">VALOR LIQUIDO</option><option value="valor_bruto">VALOR BRUTO</option><option value="valor_total_liquido">VALOR TOTAL LIQUIDO</option>
            </Selecao>
          </Linha>
          <Linha rotulo="Tolerância (R$)" dica="Diferença aceita, para mais ou para menos. Arredondamento: centavo.">
            <Entrada type="number" min={0} step="0.01" className="w-28" value={(cfg.tolerancia_centavos / 100).toFixed(2)}
              onChange={(e) => muda('tolerancia_centavos', Math.max(0, Math.round(Number(e.target.value) * 100)))} />
          </Linha>
          <Linha rotulo="Venda lançada em outro mês" dica="Homologado: conciliado com aviso.">
            <Selecao value={cfg.competencia_diferente_concilia ? 's' : 'n'} onChange={(e) => muda('competencia_diferente_concilia', e.target.value === 's')}>
              <option value="s">Conciliado com aviso</option><option value="n">Divergência de data</option>
            </Selecao>
          </Linha>
          <Linha rotulo="Desconto de funcionário (%)" dica="Exatamente este percentual do VALOR LIQUIDO (homologado: 30%). Qualquer outro desconto é erro operacional.">
            <Entrada type="number" min={0} max={100} className="w-28" value={cfg.desconto_funcionario_pct} onChange={(e) => muda('desconto_funcionario_pct', Math.min(100, Math.max(0, Number(e.target.value))))} />
          </Linha>
          <Linha rotulo="Venda com desconto de funcionário" dica="Homologado: conciliado com aviso.">
            <Selecao value={cfg.desconto_funcionario_concilia ? 's' : 'n'} onChange={(e) => muda('desconto_funcionario_concilia', e.target.value === 's')}>
              <option value="n">Divergência explicada</option><option value="s">Conciliado com aviso</option>
            </Selecao>
          </Linha>
          <Linha rotulo="Regra de valor homologada" dica="Desligado: diferença de valor aparece só como observação.">
            <Sim valor={cfg.regra_valor_homologada} aoMudar={(v) => muda('regra_valor_homologada', v)} />
          </Linha>
          <Linha rotulo="Data da Floracell" dica="Comparada com a data do pedido na plataforma (o Linx não tem data).">
            <Selecao value={cfg.campo_data_floracell} onChange={(e) => muda('campo_data_floracell', e.target.value as ConfigConciliacao['campo_data_floracell'])}>
              <option value="emissao">EMISSAO</option><option value="previsao_entrega">PREVISAO ENTREGA</option>
            </Selecao>
          </Linha>
          <Linha rotulo="Tolerância (dias)">
            <Entrada type="number" min={0} className="w-28" value={cfg.tolerancia_dias} onChange={(e) => muda('tolerancia_dias', Math.max(0, Number(e.target.value)))} />
          </Linha>
          <Linha rotulo="Regra de data homologada" dica="Desligado (padrão): diferença de data é só informativa.">
            <Sim valor={cfg.regra_data_homologada} aoMudar={(v) => muda('regra_data_homologada', v)} />
          </Linha>
          <Botao variante="fantasma" tamanho="pequeno" onClick={() => setCfg(CONFIG_PADRAO)}>Voltar ao padrão</Botao>
        </Cartao>
      </fieldset>
    </div>
  );
}

const Regra = ({ texto }: { texto: string }) => <p className="text-sm text-slate-700">✓ {texto}</p>;

function Linha({ rotulo, dica, children }: { rotulo: string; dica?: string; children: ReactNode }) {
  return <Campo rotulo={rotulo} dica={dica}>{children}</Campo>;
}

function Sim({ valor, aoMudar }: { valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <Selecao value={valor ? 's' : 'n'} onChange={(e) => aoMudar(e.target.value === 's')} className="w-28">
      <option value="s">Sim</option><option value="n">Não</option>
    </Selecao>
  );
}
