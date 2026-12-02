import { supabase, exigirOrg } from '../supabase.ts';
import { caminhoStorage, montarPayload, type Preparacao } from './importar.ts';
import type { Fonte, Nivel } from './tipos.ts';

/**
 * Acesso ao banco do módulo. Tudo passa pela RLS (org_id do usuário).
 */

export const BUCKET = 'manipulados-arquivos';

export type StatusLote = 'IMPORTADO' | 'COM_ERROS' | 'SUBSTITUIDO';

export interface Lote {
  id: string;
  fonte: Fonte;
  competencia: string;
  versao: number;
  status: StatusLote;
  layout_versao: string;
  aba: string | null;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  total_linhas: number;
  linhas_validas: number;
  linhas_invalidas: number;
  linhas_vazias: number;
  possiveis_duplicidades: number;
  metadados: Record<string, unknown>;
  criado_em: string;
  criado_por: string | null;
  substituido_por: string | null;
  mani_arquivos: { nome_arquivo: string; sha256: string; tamanho_bytes: number; formato: string; storage_path: string } | null;
}

export interface ResultadoConfirmacao {
  duplicado: boolean;
  lote_id: string;
  arquivo_id: string;
  versao?: number;
  substituiu?: string | null;
}

function falha(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/**
 * Confirma a importação:
 * 1. Guarda o arquivo ORIGINAL no Storage (caminho pelo hash; nunca sobrescreve).
 * 2. Chama a função do banco, que grava arquivo + lote + registros + erros
 *    numa transação só — ou entra tudo, ou nada.
 */
export async function confirmarImportacao(prep: Extract<Preparacao, { ok: true }>, bytes: Uint8Array): Promise<ResultadoConfirmacao> {
  const org = exigirOrg();
  const caminho = caminhoStorage(org, prep.fonte, prep.arquivo.sha256, prep.arquivo.extensao);

  const { error: erroUpload } = await supabase.storage.from(BUCKET).upload(caminho, new Blob([bytes.slice()]), {
    upsert: false,
    contentType: prep.arquivo.extensao === '.xlsx'
      ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : 'application/vnd.ms-excel',
  });
  // Já existir no Storage é esperado na reimportação do mesmo arquivo.
  if (erroUpload && !/exists|duplicate/i.test(erroUpload.message)) {
    throw new Error(`Falha ao guardar o arquivo original: ${erroUpload.message}`);
  }

  const { data, error } = await supabase.rpc('mani_confirmar_importacao', { p: montarPayload(org, prep, caminho) });
  falha(error);
  return data as ResultadoConfirmacao;
}

export async function listarLotes(filtro: { competencia?: string; fonte?: Fonte } = {}): Promise<Lote[]> {
  let q = supabase
    .from('mani_lotes')
    .select('*, mani_arquivos ( nome_arquivo, sha256, tamanho_bytes, formato, storage_path )')
    .eq('org_id', exigirOrg())
    .order('criado_em', { ascending: false })
    .limit(200);
  if (filtro.competencia) q = q.eq('competencia', filtro.competencia);
  if (filtro.fonte) q = q.eq('fonte', filtro.fonte);
  const { data, error } = await q;
  falha(error);
  return (data ?? []) as Lote[];
}

export interface ErroImportacao {
  id: string;
  linha_origem: number | null;
  nivel: Nivel;
  codigo: string;
  coluna: string | null;
  valor_original: string | null;
  mensagem: string;
}

export async function listarErros(loteId: string): Promise<ErroImportacao[]> {
  const { data, error } = await supabase
    .from('mani_import_erros')
    .select('id, linha_origem, nivel, codigo, coluna, valor_original, mensagem')
    .eq('lote_id', loteId)
    .order('linha_origem', { ascending: true, nullsFirst: true })
    .limit(2000);
  falha(error);
  return (data ?? []) as ErroImportacao[];
}

/** Link temporário (5 min) para baixar o arquivo original exatamente como chegou. */
export async function linkDoOriginal(storagePath: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 300, { download: true });
  falha(error);
  return data!.signedUrl;
}

// ------------------------------------------------------------ pedidos (SaaS interna)

export type Canal = 'SITE' | 'TELEFONE';

export interface Pedido {
  id: string;
  canal: Canal;
  protocolo_site: string | null;
  numero_venda: string | null;
  filial: string | null;
  cliente: string | null;
  data_pedido: string | null;
  valor_centavos: number | null;
  observacao: string | null;
  criado_em: string;
  atualizado_em: string;
}

export type NovoPedido = Omit<Pedido, 'id' | 'criado_em' | 'atualizado_em'>;

export async function listarPedidos(filtro: { inicio?: string; fim?: string; busca?: string } = {}): Promise<Pedido[]> {
  let q = supabase.from('mani_pedidos').select('*').eq('org_id', exigirOrg())
    .order('data_pedido', { ascending: false, nullsFirst: false }).limit(500);
  if (filtro.inicio) q = q.gte('data_pedido', filtro.inicio);
  if (filtro.fim) q = q.lte('data_pedido', filtro.fim);
  const b = filtro.busca?.trim();
  if (b) {
    const s = b.replace(/[%,()]/g, '');
    q = q.or(`protocolo_site.ilike.%${s}%,numero_venda.ilike.%${s}%,cliente.ilike.%${s}%`);
  }
  const { data, error } = await q;
  falha(error);
  return (data ?? []) as Pedido[];
}

function traduzirConflito(msg: string): string {
  if (msg.includes('ux_mani_pedidos_protocolo')) return 'Já existe um pedido com este protocolo do site.';
  if (msg.includes('ux_mani_pedidos_venda')) return 'Já existe um pedido com este número de venda nesta filial.';
  if (msg.includes('site_tem_protocolo')) return 'Pedido do site precisa do protocolo.';
  if (msg.includes('telefone_tem_venda')) return 'Pedido por telefone precisa do número da venda.';
  return msg;
}

export async function salvarPedido(p: NovoPedido, id?: string): Promise<void> {
  const corpo = { ...p, protocolo_site: p.canal === 'TELEFONE' ? null : p.protocolo_site };
  const { error } = id
    ? await supabase.from('mani_pedidos').update(corpo).eq('id', id)
    : await supabase.from('mani_pedidos').insert({ ...corpo, org_id: exigirOrg() });
  if (error) throw new Error(traduzirConflito(error.message));
}
