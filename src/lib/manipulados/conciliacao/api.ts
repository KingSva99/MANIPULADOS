import { supabase, exigirOrg } from '../../supabase.ts';
import { sha256 } from '../planilha.ts';
import { conciliar, resumir, somarMeses } from './motor.ts';
import {
  CONFIG_PADRAO, MOTOR_VERSAO, type ConfigConciliacao, type FloracellMotor, type LinxMotor, type PedidoMotor,
  type Resultado, type Status,
} from './tipos.ts';

const PAGINA = 1000;

/** O PostgREST devolve no máximo 1000 linhas por vez: busca tudo em páginas. */
async function todos<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1);
    if (error) throw new Error(error.message);
    const lote = (data ?? []) as T[];
    out.push(...lote);
    if (lote.length < PAGINA) return out;
  }
}

// ------------------------------------------------------------------ regras

export async function carregarConfig(): Promise<ConfigConciliacao> {
  const { data, error } = await supabase.from('mani_config').select('config').eq('org_id', exigirOrg()).maybeSingle();
  if (error) throw new Error(error.message);
  return { ...CONFIG_PADRAO, ...((data?.config as Partial<ConfigConciliacao>) ?? {}) };
}

export async function salvarConfig(config: ConfigConciliacao): Promise<void> {
  const { error } = await supabase.from('mani_config').upsert({ org_id: exigirOrg(), config });
  if (error) throw new Error(/row-level security/i.test(error.message) ? 'Só quem gerencia a empresa pode alterar as regras.' : error.message);
}

// ------------------------------------------------------------------ entrada do motor

interface LoteVigente { id: string; fonte: 'LINX' | 'FLORACELL'; competencia: string }

async function lotesVigentes(competencias: string[]): Promise<LoteVigente[]> {
  const { data, error } = await supabase.from('mani_lotes').select('id, fonte, competencia')
    .eq('org_id', exigirOrg()).neq('status', 'SUBSTITUIDO').in('competencia', competencias);
  if (error) throw new Error(error.message);
  return (data ?? []) as LoteVigente[];
}

export async function carregarEntrada(competencia: string, config: ConfigConciliacao) {
  const org = exigirOrg();
  const meses: string[] = [];
  for (let i = -config.janela_meses; i <= config.janela_meses; i++) meses.push(somarMeses(competencia, i));
  const lotes = await lotesVigentes(meses);
  const compDoLote = new Map(lotes.map((l) => [l.id, l.competencia]));
  const ids = (f: string) => lotes.filter((l) => l.fonte === f).map((l) => l.id);

  const [linxBruto, floraBruto, pedidosBruto] = await Promise.all([
    ids('LINX').length ? todos<Omit<LinxMotor, 'competencia'>>((de, ate) => supabase.from('mani_linx_registros')
      .select('id, lote_id, linha_origem, protocolo_original, protocolo_normalizado, protocolo_formato, nr_ecf, cd_filial, valor_centavos, valido')
      .in('lote_id', ids('LINX')).order('id').range(de, ate)) : Promise.resolve([]),
    ids('FLORACELL').length ? todos<Omit<FloracellMotor, 'competencia' | 'cliente'> & { cliente_normalizado: string | null }>((de, ate) => supabase.from('mani_floracell_registros')
      .select('id, lote_id, linha_origem, venda, filial_convenio, cliente_normalizado, emissao, previsao_entrega, valor_bruto_centavos, valor_liquido_centavos, valor_total_liquido_centavos, desconto_aplicado, pedido_ecommerce, valido')
      .in('lote_id', ids('FLORACELL')).order('id').range(de, ate)) : Promise.resolve([]),
    todos<PedidoMotor & { criado_em: string; atualizado_em: string }>((de, ate) => supabase.from('mani_pedidos')
      .select('id, canal, protocolo_site, numero_venda, filial, cliente, data_pedido, valor_centavos, criado_em, atualizado_em')
      .eq('org_id', org).order('id').range(de, ate)),
  ]);

  const linx: LinxMotor[] = linxBruto.map((r) => ({ ...r, competencia: compDoLote.get(r.lote_id)! }));
  const floracell: FloracellMotor[] = floraBruto
    .map(({ cliente_normalizado, ...r }) => ({ ...r, cliente: cliente_normalizado, competencia: compDoLote.get(r.lote_id)! }));
  const pedidos: PedidoMotor[] = pedidosBruto.map((p) => ({
    ...p, competencia: `${(p.data_pedido ?? p.criado_em).slice(0, 7)}-01`,
  }));

  const periodos = {
    LINX: [...new Set(lotes.filter((l) => l.fonte === 'LINX').map((l) => l.competencia))],
    FLORACELL: [...new Set(lotes.filter((l) => l.fonte === 'FLORACELL').map((l) => l.competencia))],
  };

  // Impressão da entrada: lotes vigentes + pedidos (com a última alteração) + regras + versão do motor.
  const impressao = await sha256(new TextEncoder().encode(JSON.stringify({
    motor: MOTOR_VERSAO, config, competencia,
    lotes: lotes.map((l) => l.id).sort(),
    pedidos: pedidosBruto.map((p) => `${p.id}:${p.atualizado_em}`).sort(),
  })));

  return { entrada: { competencia, config, linx, floracell, pedidos, periodos }, lotes, impressao };
}

// ------------------------------------------------------------------ reprocessar

export interface ResultadoReprocesso {
  competencia: string;
  sem_mudanca: boolean;
  execucao_id: string;
  mudancas: number;
  primeiro: boolean;
  contagens: Record<Status, number>;
}

export async function reprocessar(competencia: string, motivo: string): Promise<ResultadoReprocesso> {
  const config = await carregarConfig();
  const { entrada, lotes, impressao } = await carregarEntrada(competencia, config);
  const resultados = conciliar(entrada);
  const contagens = resumir(resultados);
  const { data, error } = await supabase.rpc('mani_registrar_conciliacao', {
    p: {
      org_id: exigirOrg(), competencia, motivo, impressao, motor_versao: MOTOR_VERSAO, config,
      lotes: lotes.map((l) => ({ id: l.id, fonte: l.fonte, competencia: l.competencia })),
      contagens, resultados,
    },
  });
  if (error) throw new Error(error.message);
  const r = data as { sem_mudanca: boolean; execucao_id: string; mudancas?: number; anterior?: string | null };
  return { competencia, sem_mudanca: r.sem_mudanca, execucao_id: r.execucao_id, mudancas: r.mudancas ?? 0, primeiro: !r.sem_mudanca && !r.anterior, contagens };
}

/**
 * Reprocessa a competência e as vizinhas que tenham arquivo (uma importação
 * de outubro pode resolver uma pendência de setembro ou novembro).
 */
export async function reprocessarAfetadas(competencia: string, motivo: string): Promise<ResultadoReprocesso[]> {
  const config = await carregarConfig();
  const vizinhas: string[] = [];
  for (let i = -config.janela_meses; i <= config.janela_meses; i++) if (i !== 0) vizinhas.push(somarMeses(competencia, i));
  const comArquivo = new Set((await lotesVigentes(vizinhas)).map((l) => l.competencia));
  const { data: fech, error: ef } = await supabase.from('mani_fechamentos').select('competencia').eq('org_id', exigirOrg()).eq('situacao', 'FECHADO');
  if (ef) throw new Error(ef.message);
  const fechadas = new Set((fech ?? []).map((x) => String(x.competencia)));
  // Período fechado não é reprocessado (o banco recusaria): fica como está até ser reaberto.
  const alvo = [competencia, ...vizinhas.filter((c) => comArquivo.has(c))].filter((c) => !fechadas.has(c));
  const out: ResultadoReprocesso[] = [];
  for (const c of alvo) out.push(await reprocessar(c, motivo)); // em sequência: cada uma é uma transação
  return out;
}

// ------------------------------------------------------------------ consultas

export interface Execucao {
  id: string;
  competencia: string;
  vigente: boolean;
  motivo: string;
  motor_versao: string;
  config: ConfigConciliacao;
  contagens: Record<Status, number>;
  total: number;
  mudancas: number;
  criado_em: string;
}

export async function listarExecucoes(competencia: string): Promise<Execucao[]> {
  const { data, error } = await supabase.from('mani_conciliacao_execucoes')
    .select('id, competencia, vigente, motivo, motor_versao, config, contagens, total, mudancas, criado_em')
    .eq('org_id', exigirOrg()).eq('competencia', competencia).order('criado_em', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as Execucao[];
}

export type ResultadoSalvo = Resultado & { id: string };

export async function resultadosDaExecucao(execucaoId: string): Promise<ResultadoSalvo[]> {
  return todos<ResultadoSalvo>((de, ate) => supabase.from('mani_conciliacao_resultados').select('*')
    .eq('execucao_id', execucaoId).order('chave').range(de, ate));
}

export interface MudancaSalva {
  id: string; chave: string; status_anterior: Status | null; status_novo: Status | null; motivo: string;
}

export async function mudancasDaExecucao(execucaoId: string): Promise<MudancaSalva[]> {
  return todos<MudancaSalva>((de, ate) => supabase.from('mani_conciliacao_mudancas')
    .select('id, chave, status_anterior, status_novo, motivo').eq('execucao_id', execucaoId).order('chave').range(de, ate));
}

/** As três fontes de um resultado, com todos os campos originais. */
export async function fontesDoResultado(r: Pick<Resultado, 'linx_ids' | 'floracell_ids' | 'pedido_ids' | 'sugestoes'>) {
  const sugLinx = r.sugestoes.filter((s) => s.fonte === 'LINX').map((s) => s.registro_id);
  const sugFlora = r.sugestoes.filter((s) => s.fonte === 'FLORACELL').map((s) => s.registro_id);
  const busca = async (tabela: string, ids: string[]) => {
    if (!ids.length) return [];
    const { data, error } = await supabase.from(tabela).select('*').in('id', ids);
    if (error) throw new Error(error.message);
    return (data ?? []) as Record<string, unknown>[];
  };
  const [linx, floracell, pedidos, sugestoesLinx, sugestoesFlora] = await Promise.all([
    busca('mani_linx_registros', r.linx_ids), busca('mani_floracell_registros', r.floracell_ids),
    busca('mani_pedidos', r.pedido_ids), busca('mani_linx_registros', sugLinx), busca('mani_floracell_registros', sugFlora),
  ]);
  return { linx, floracell, pedidos, sugestoes: [...sugestoesLinx, ...sugestoesFlora] };
}

/**
 * Reprocessa todos os meses que já têm processamento e não estão fechados.
 * Usado quando as regras mudam: sem isso a regra nova só valeria no próximo
 * processamento manual, e a tela de Fechamento continuaria mostrando o antigo.
 */
export async function reprocessarMesesAbertos(motivo: string): Promise<ResultadoReprocesso[]> {
  const org = exigirOrg();
  const [{ data: ex, error: e1 }, { data: fech, error: e2 }] = await Promise.all([
    supabase.from('mani_conciliacao_execucoes').select('competencia').eq('org_id', org).eq('vigente', true),
    supabase.from('mani_fechamentos').select('competencia').eq('org_id', org).eq('situacao', 'FECHADO'),
  ]);
  if (e1 || e2) throw new Error((e1 ?? e2)!.message);
  const fechadas = new Set((fech ?? []).map((x) => String(x.competencia)));
  const meses = [...new Set((ex ?? []).map((x) => String(x.competencia)))].filter((c) => !fechadas.has(c)).sort();
  const out: ResultadoReprocesso[] = [];
  for (const c of meses) out.push(await reprocessar(c, motivo));
  return out;
}
