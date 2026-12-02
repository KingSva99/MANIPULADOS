import { Etiqueta } from './ui';
import type { CorIndicador } from './comum';
import type { ErroOperacional, Origem, Status } from '../lib/manipulados/conciliacao/tipos';

export const ROTULO_STATUS: Record<Status, { texto: string; cor: string; descricao: string }> = {
  CONCILIADO: { texto: 'Conciliado', cor: 'verde', descricao: 'Mesma venda nas fontes, valores conferem.' },
  PENDENTE_VINCULO_SAAS: { texto: 'Pendente de vínculo', cor: 'ambar', descricao: 'Falta o pedido ou o número da venda na plataforma.' },
  LINX_SEM_FLORACELL: { texto: 'Venda não localizada na Floracell', cor: 'vermelho', descricao: 'Lançada no Linx, mas a venda não existe na Floracell para essa loja.' },
  FLORACELL_SEM_LINX: { texto: 'Venda não localizada no Linx', cor: 'vermelho', descricao: 'Cobrada pela Floracell, sem lançamento correspondente no Linx.' },
  PROTOCOLO_NAO_LOCALIZADO: { texto: 'Protocolo não localizado', cor: 'vermelho', descricao: 'Protocolo vazio, irregular ou inexistente nas outras fontes.' },
  DIVERGENCIA_VALOR: { texto: 'Divergência de valor', cor: 'vermelho', descricao: 'Identificada, mas o valor não confere.' },
  DIVERGENCIA_DATA: { texto: 'Divergência de data', cor: 'ambar', descricao: 'Identificada, mas em competência/data diferente.' },
  DUPLICIDADE_POTENCIAL: { texto: 'Duplicidade potencial', cor: 'vermelho', descricao: 'A mesma venda aparece mais de uma vez.' },
  CONFLITO_VINCULO: { texto: 'Conflito de vínculo', cor: 'vermelho', descricao: 'Vínculos contraditórios: precisa de análise humana.' },
  REGISTRO_INVALIDO: { texto: 'Registro inválido no arquivo', cor: 'vermelho', descricao: 'Linha do arquivo com cupom, loja, venda ou valor ausente/ilegível.' },
  AGUARDANDO_ARQUIVO: { texto: 'Aguardando arquivo/período', cor: 'cinza', descricao: 'Falta importar uma fonte ou período para concluir.' },
};

export const ROTULO_ERRO: Record<ErroOperacional, string> = {
  PROTOCOLO_VAZIO: 'Protocolo vazio',
  PROTOCOLO_NOME: 'Nome no lugar do protocolo',
  PROTOCOLO_GENERICO: 'Protocolo genérico (0, 1, 11111…)',
  PROTOCOLO_IRREGULAR: 'Protocolo irregular',
};

export const ROTULO_ORIGEM: Record<Origem, string> = { SITE: 'Site', TELEFONE: 'Telefone', NAO_IDENTIFICADA: 'Não identificada' };

export function EtiquetaStatus({ status }: { status: Status }) {
  const s = ROTULO_STATUS[status];
  return <span title={s.descricao}><Etiqueta cor={s.cor}>{s.texto}</Etiqueta></span>;
}

/** Cor do indicador de cada status: verde concilia, âmbar pede atenção, vermelho é problema. */
export function corDoStatus(s: Status | 'COM_AVISO' | 'JUSTIFICADAS' | ''): CorIndicador {
  if (s === '' || s === 'JUSTIFICADAS') return 'accent';
  if (s === 'CONCILIADO') return 'sucesso';
  if (s === 'AGUARDANDO_ARQUIVO') return 'neutro';
  if (s === 'COM_AVISO' || s === 'PENDENTE_VINCULO_SAAS' || s === 'DIVERGENCIA_DATA') return 'alerta';
  return 'perigo';
}
