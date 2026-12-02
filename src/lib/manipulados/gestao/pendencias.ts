import type { Status } from '../conciliacao/tipos.ts';

/**
 * Regras de tratamento das pendências (espelham as funções do banco — o
 * banco é quem decide; a tela só não oferece o que seria recusado).
 */

export type TipoBaixa =
  | 'CORRECAO_VINCULO' | 'CORRECAO_ORIGEM' | 'DIVERGENCIA_JUSTIFICADA'
  | 'REGISTRO_CANCELADO' | 'DUPLICIDADE_CONFIRMADA' | 'EXCECAO_APROVADA';

export const TIPOS_BAIXA: { tipo: TipoBaixa; rotulo: string; descricao: string; categorias: Status[] | 'TODAS'; soAdmin?: boolean }[] = [
  { tipo: 'CORRECAO_VINCULO', rotulo: 'Correção de vínculo', descricao: 'O pedido/vínculo na plataforma foi corrigido; o próximo processamento deve conciliar.',
    categorias: ['PENDENTE_VINCULO_SAAS', 'CONFLITO_VINCULO', 'PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX'] },
  { tipo: 'CORRECAO_ORIGEM', rotulo: 'Correção na origem', descricao: 'A loja/Floracell corrigiu o registro na origem; aguarda o próximo arquivo.',
    categorias: ['PROTOCOLO_NAO_LOCALIZADO', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA', 'DUPLICIDADE_POTENCIAL', 'REGISTRO_INVALIDO'] },
  { tipo: 'DIVERGENCIA_JUSTIFICADA', rotulo: 'Divergência justificada', descricao: 'A diferença existe e tem explicação aceita (ex.: desconto de funcionário).',
    categorias: ['DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA'] },
  { tipo: 'REGISTRO_CANCELADO', rotulo: 'Registro cancelado', descricao: 'A venda foi cancelada; o registro que sobrou não deve ser cobrado/pago.',
    categorias: ['LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR', 'REGISTRO_INVALIDO'] },
  { tipo: 'DUPLICIDADE_CONFIRMADA', rotulo: 'Registro duplicado confirmado', descricao: 'Era mesmo lançamento em dobro; estorno/ajuste encaminhado.',
    categorias: ['DUPLICIDADE_POTENCIAL'] },
  { tipo: 'EXCECAO_APROVADA', rotulo: 'Exceção aprovada', descricao: 'Caso excepcional aprovado pela administração.', categorias: 'TODAS', soAdmin: true },
];

export function baixaPermitida(categoria: string, tipo: TipoBaixa): boolean {
  const t = TIPOS_BAIXA.find((x) => x.tipo === tipo);
  return Boolean(t && (t.categorias === 'TODAS' || (t.categorias as string[]).includes(categoria)));
}

export const JUSTIFICATIVA_MINIMA = 15;

export type Papel = 'ADMIN' | 'FINANCEIRO' | 'GERENTE' | 'VENDEDOR' | 'NENHUM';

export const PODE = {
  baixar: (p: Papel) => p === 'ADMIN' || p === 'FINANCEIRO',
  tratar: (p: Papel) => p === 'ADMIN' || p === 'FINANCEIRO' || p === 'GERENTE',
  importar: (p: Papel) => p === 'ADMIN' || p === 'FINANCEIRO',
  fechar: (p: Papel) => p === 'ADMIN' || p === 'FINANCEIRO',
  reabrirPeriodo: (p: Papel) => p === 'ADMIN',
  configurar: (p: Papel) => p === 'ADMIN',
};

export const ROTULO_PAPEL: Record<Papel, string> = {
  ADMIN: 'Administrador', FINANCEIRO: 'Financeiro', GERENTE: 'Gerente', VENDEDOR: 'Vendedor/atendente', NENHUM: 'Sem acesso',
};

/** Possíveis causas e ação necessária por categoria — o "porquê" na tela de tratamento. */
export const ORIENTACAO: Record<string, { causas: string[]; acao: string }> = {
  PROTOCOLO_NAO_LOCALIZADO: {
    causas: ['Vendedor não preencheu o protocolo no Linx.', 'Digitou o nome do cliente ou um número genérico.', 'Digitou o número errado (não existe na Floracell).'],
    acao: 'Loja corrige o protocolo no Linx (número da venda Floracell ou protocolo do site) e reexporta; ou registrar a correção.',
  },
  FLORACELL_SEM_LINX: {
    causas: ['Venda feita no Linx sem protocolo (veja sugestões).', 'Venda cancelada na loja, mas cobrada pela Floracell.', 'Venda ainda não lançada no Linx.'],
    acao: 'Localizar o cupom no Linx (use as sugestões) e corrigir o protocolo; se foi cancelada, contestar com a Floracell.',
  },
  LINX_SEM_FLORACELL: {
    causas: ['Floracell não incluiu a venda no relatório.', 'Número da venda na plataforma digitado errado.', 'Venda de outro mês ainda não importado.'],
    acao: 'Conferir com a Floracell e com o pedido na plataforma.',
  },
  DIVERGENCIA_VALOR: {
    causas: ['Desconto dado no balcão (funcionário: até 30%).', 'Valor digitado errado no Linx.', 'Floracell cobrou valor diferente do combinado.'],
    acao: 'Confirmar o motivo da diferença; justificar (desconto autorizado) ou pedir correção.',
  },
  DIVERGENCIA_DATA: { causas: ['Data do pedido e emissão em dias diferentes.'], acao: 'Conferir se é a mesma venda e justificar.' },
  DUPLICIDADE_POTENCIAL: {
    causas: ['Cupom lançado em dobro no Linx.', 'Mesmo protocolo usado em duas vendas diferentes.', 'Floracell listou a venda duas vezes.'],
    acao: 'Verificar os lançamentos; confirmar duplicidade e pedir estorno, ou corrigir o protocolo de uma delas.',
  },
  CONFLITO_VINCULO: {
    causas: ['A mesma venda foi ligada a dois pedidos na plataforma.', 'Filial diferente entre Linx e Floracell.', 'Número que é protocolo de um pedido e venda de outro.'],
    acao: 'Análise humana: corrigir o pedido errado na plataforma ou o lançamento na origem. Bloqueia o fechamento até ser resolvido ou justificado.',
  },
  REGISTRO_INVALIDO: {
    causas: ['Exportação do Linx/Floracell com coluna vazia ou corrompida.', 'Lançamento feito sem cupom, loja ou valor.'],
    acao: 'Corrigir o lançamento na origem e reimportar o arquivo; se a venda não existe, dar baixa como registro cancelado.',
  },
  PENDENTE_VINCULO_SAAS: {
    causas: ['Pedido do site sem número da venda.', 'Protocolo do site não cadastrado na plataforma.'],
    acao: 'Completar o pedido (protocolo e número da venda) no módulo de pedidos da plataforma; a conciliação atualiza no próximo processamento.',
  },
};
