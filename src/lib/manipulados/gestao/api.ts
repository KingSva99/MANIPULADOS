import { supabase, exigirOrg } from '../../supabase.ts';
import type { Execucao, ResultadoSalvo } from '../conciliacao/api.ts';
import type { TipoBaixa } from './pendencias.ts';

const PAGINA = 1000;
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
const falha = (e: { message: string } | null) => { if (e) throw new Error(traduzir(e.message)); };

/** Mensagens do banco já vêm em português; só tira o prefixo técnico quando houver. */
function traduzir(m: string) {
  return m.replace(/^.*?ERROR:\s*/, '');
}

// ------------------------------------------------------------------ pendências

export type SituacaoPendencia = 'ABERTA' | 'EM_ANALISE' | 'BAIXADA' | 'RESOLVIDA' | 'A_CONFIRMAR';

/** Precisa de alguém: aberta, em análise ou registro que sumiu do arquivo. */
export const emAberto = (s: SituacaoPendencia) => s === 'ABERTA' || s === 'EM_ANALISE' || s === 'A_CONFIRMAR';

export interface Pendencia {
  id: string;
  competencia: string;
  chave: string;
  categoria: string;
  erro_operacional: string | null;
  situacao: SituacaoPendencia;
  resultado_id: string | null;
  venda: string | null;
  protocolo: string | null;
  origem: string | null;
  filial: string | null;
  valor_centavos: number | null;
  motivo: string | null;
  aberta_em: string;
  atualizada_em: string;
  responsavel: string | null;
  proxima_acao: string | null;
  resolvida_em: string | null;
  resolucao_tipo: string | null;
  resolucao_motivo: string | null;
  resolucao_justificativa: string | null;
}

export async function listarPendencias(competencia?: string): Promise<Pendencia[]> {
  return todos<Pendencia>((de, ate) => {
    let q = supabase.from('mani_pendencias').select('*').eq('org_id', exigirOrg());
    if (competencia) q = q.eq('competencia', competencia);
    return q.order('aberta_em').order('chave').range(de, ate);
  });
}

export async function resultadoPorId(id: string): Promise<ResultadoSalvo | null> {
  const { data, error } = await supabase.from('mani_conciliacao_resultados').select('*').eq('id', id).maybeSingle();
  falha(error);
  return data as ResultadoSalvo | null;
}

export interface Tratativa {
  id: string; criado_em: string; usuario_email: string | null; justificativa: string | null; responsavel: string | null;
  evidencia: string | null; proxima_acao: string | null; observacoes: string | null;
}

export async function tratativas(pendenciaId: string): Promise<Tratativa[]> {
  const { data, error } = await supabase.from('mani_pendencia_tratativas').select('*').eq('pendencia_id', pendenciaId).order('criado_em');
  falha(error);
  return (data ?? []) as Tratativa[];
}

export async function registrarTratativa(pendenciaId: string, t: Partial<Omit<Tratativa, 'id' | 'criado_em' | 'usuario_email'>>) {
  const { error } = await supabase.rpc('mani_registrar_tratativa', { p_id: pendenciaId, p: t });
  falha(error);
}

export async function baixarPendencia(id: string, tipo: TipoBaixa, motivo: string, justificativa: string) {
  const { error } = await supabase.rpc('mani_baixar_pendencia', { p_id: id, p_tipo: tipo, p_motivo: motivo, p_justificativa: justificativa });
  falha(error);
}

export async function reabrirPendencia(id: string, justificativa: string) {
  const { error } = await supabase.rpc('mani_reabrir_pendencia', { p_id: id, p_justificativa: justificativa });
  falha(error);
}

// ------------------------------------------------------------------ auditoria

export interface Evento {
  id: string; criado_em: string; usuario_email: string | null; tipo: string; competencia: string | null;
  entidade: string | null; entidade_id: string | null; chave: string | null; valor_anterior: string | null;
  valor_novo: string | null; justificativa: string | null; detalhes: Record<string, unknown>;
}

export async function listarEventos(f: { tipo?: string; competencia?: string; entidadeId?: string; limite?: number } = {}): Promise<Evento[]> {
  let q = supabase.from('mani_eventos').select('*').eq('org_id', exigirOrg()).order('criado_em', { ascending: false }).limit(f.limite ?? 500);
  if (f.tipo) q = q.eq('tipo', f.tipo);
  if (f.competencia) q = q.eq('competencia', f.competencia);
  if (f.entidadeId) q = q.eq('entidade_id', f.entidadeId);
  const { data, error } = await q;
  falha(error);
  return (data ?? []) as Evento[];
}

// ------------------------------------------------------------------ fechamento

export interface ItemChecklist { item: string; ok: boolean; critico: boolean; detalhe?: string }
export interface Verificacao { pode_fechar: boolean; itens: ItemChecklist[]; execucao_id: string | null; fechado: boolean }

export async function verificarFechamento(competencia: string): Promise<Verificacao> {
  const { data, error } = await supabase.rpc('mani_verificar_fechamento', { p_org: exigirOrg(), p_comp: competencia });
  falha(error);
  return data as Verificacao;
}

export async function fecharPeriodo(competencia: string, observacao: string) {
  const { error } = await supabase.rpc('mani_fechar_periodo', { p_org: exigirOrg(), p_comp: competencia, p_observacao: observacao });
  falha(error);
}

export async function reabrirPeriodo(competencia: string, justificativa: string) {
  const { error } = await supabase.rpc('mani_reabrir_periodo', { p_org: exigirOrg(), p_comp: competencia, p_justificativa: justificativa });
  falha(error);
}

export interface Fechamento {
  id: string; competencia: string; versao: number; situacao: 'FECHADO' | 'REABERTO'; execucao_id: string;
  resumo: Record<string, unknown> & { contagens: Record<string, number> }; pendencias: unknown[]; observacao: string | null;
  fechado_em: string; reaberto_em: string | null; motivo_reabertura: string | null;
}

export async function listarFechamentos(competencia?: string): Promise<Fechamento[]> {
  let q = supabase.from('mani_fechamentos').select('*').eq('org_id', exigirOrg()).order('competencia', { ascending: false }).order('versao', { ascending: false });
  if (competencia) q = q.eq('competencia', competencia);
  const { data, error } = await q;
  falha(error);
  return (data ?? []) as Fechamento[];
}

export async function competenciasFechadas(): Promise<Set<string>> {
  const { data, error } = await supabase.from('mani_fechamentos').select('competencia').eq('org_id', exigirOrg()).eq('situacao', 'FECHADO');
  falha(error);
  return new Set((data ?? []).map((x) => String(x.competencia)));
}

// ------------------------------------------------------------------ séries para indicadores

/** Execução vigente de cada competência (para evolução mês a mês). */
export async function execucoesVigentes(): Promise<Execucao[]> {
  const { data, error } = await supabase.from('mani_conciliacao_execucoes')
    .select('id, competencia, vigente, motivo, motor_versao, config, contagens, total, mudancas, criado_em')
    .eq('org_id', exigirOrg()).eq('vigente', true).order('competencia');
  falha(error);
  return (data ?? []) as Execucao[];
}

export async function papelAtual(): Promise<string> {
  const { data, error } = await supabase.rpc('mani_papel', { p_org: exigirOrg() });
  falha(error);
  return String(data);
}
