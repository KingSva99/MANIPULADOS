/**
 * Tipos do motor de conciliação (Fase 2).
 *
 * O motor é uma função pura: recebe os registros já normalizados na Fase 1
 * (Linx, Floracell, pedidos da SaaS) e a configuração, e devolve um
 * resultado por venda. Não acessa banco nem rede — por isso é testável.
 */

export type Status =
  | 'CONCILIADO'
  | 'PENDENTE_VINCULO_SAAS'
  | 'LINX_SEM_FLORACELL'
  | 'FLORACELL_SEM_LINX'
  | 'PROTOCOLO_NAO_LOCALIZADO'
  | 'DIVERGENCIA_VALOR'
  | 'DIVERGENCIA_DATA'
  | 'DUPLICIDADE_POTENCIAL'
  | 'CONFLITO_VINCULO'
  | 'AGUARDANDO_ARQUIVO'
  /** Linha do arquivo com dado obrigatório ausente ou ilegível: não some, vira pendência. */
  | 'REGISTRO_INVALIDO';

export const STATUS: Status[] = [
  'CONCILIADO', 'PENDENTE_VINCULO_SAAS', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX',
  'PROTOCOLO_NAO_LOCALIZADO', 'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA',
  'DUPLICIDADE_POTENCIAL', 'CONFLITO_VINCULO', 'AGUARDANDO_ARQUIVO', 'REGISTRO_INVALIDO',
];

/** Em que camada a venda parou. */
export type Etapa = 'IDENTIFICACAO' | 'FINANCEIRA' | 'CONCLUIDA';

export type Origem = 'SITE' | 'TELEFONE' | 'NAO_IDENTIFICADA';

/** Erro operacional na origem (o que a tela de Pendências mostra). */
export type ErroOperacional =
  | 'PROTOCOLO_VAZIO'
  | 'PROTOCOLO_NOME'
  | 'PROTOCOLO_GENERICO'
  | 'PROTOCOLO_IRREGULAR';

export interface LinxMotor {
  id: string;
  lote_id: string;
  competencia: string;       // yyyy-mm-01 do lote
  linha_origem: number;
  protocolo_original: string | null;
  protocolo_normalizado: string | null;
  protocolo_formato: string;
  nr_ecf: string | null;
  cd_filial: string | null;
  valor_centavos: number | null;
  valido: boolean;
}

export interface FloracellMotor {
  id: string;
  lote_id: string;
  competencia: string;
  linha_origem: number;
  venda: string | null;
  filial_convenio: string | null;
  cliente: string | null;
  emissao: string | null;
  previsao_entrega: string | null;
  valor_bruto_centavos: number | null;
  valor_liquido_centavos: number | null;
  valor_total_liquido_centavos: number | null;
  /** DESCONTO APLICADO da Floracell (%), para conferir o total líquido. */
  desconto_aplicado?: number | null;
  pedido_ecommerce: string | null;
  valido: boolean;
}

export interface PedidoMotor {
  id: string;
  canal: 'SITE' | 'TELEFONE';
  protocolo_site: string | null;
  numero_venda: string | null;
  filial: string | null;
  cliente: string | null;
  data_pedido: string | null;
  valor_centavos: number | null;
  /** Mês em que o pedido "mora" (data do pedido ou, sem ela, a criação). */
  competencia: string;
}

export type CampoValorFloracell = 'valor_liquido' | 'valor_bruto' | 'valor_total_liquido';
export type CampoDataFloracell = 'emissao' | 'previsao_entrega';

export interface ConfigConciliacao {
  /** Valor da Floracell comparado ao Vlr_it do Linx. Homologado: VALOR LIQUIDO. */
  campo_valor_floracell: CampoValorFloracell;
  /** Diferença aceita, em centavos (para mais ou para menos). */
  tolerancia_centavos: number;
  /** Só com a regra homologada a diferença vira DIVERGÊNCIA DE VALOR; senão é observação. */
  regra_valor_homologada: boolean;

  campo_data_floracell: CampoDataFloracell;
  tolerancia_dias: number;
  /** Sem homologação, diferença de data é só observação. */
  regra_data_homologada: boolean;

  /** Meses antes/depois procurados (venda em outro período). */
  janela_meses: number;
  /** Exigir pedido na SaaS para conciliar. */
  exigir_saas: boolean;
  /** "3373070-T-DAPHINE" → 3373070 (homologado em 25/11/2026: nome também é ignorado). */
  aceitar_sufixo_textual: boolean;
  /** Venda em mês diferente entre Linx e Floracell = conciliado com aviso (homologado). */
  competencia_diferente_concilia: boolean;
  /** Desconto de funcionário: EXATAMENTE este % do VALOR LIQUIDO (homologado: 30). Outro desconto = erro. */
  desconto_funcionario_pct: number;
  /** Ligado: Linx até esse % abaixo do líquido = conciliado com aviso. Desligado: divergência explicada. */
  desconto_funcionario_concilia: boolean;
}

export const CONFIG_PADRAO: ConfigConciliacao = {
  campo_valor_floracell: 'valor_liquido',
  tolerancia_centavos: 0,
  regra_valor_homologada: true,
  campo_data_floracell: 'emissao',
  tolerancia_dias: 0,
  regra_data_homologada: false,
  janela_meses: 1,
  exigir_saas: false,
  aceitar_sufixo_textual: true,
  competencia_diferente_concilia: true,
  desconto_funcionario_pct: 30,
  desconto_funcionario_concilia: true,
};

export interface EntradaMotor {
  competencia: string;
  config: ConfigConciliacao;
  linx: LinxMotor[];
  floracell: FloracellMotor[];
  pedidos: PedidoMotor[];
  /** Competências com lote vigente importado, por fonte. */
  periodos: { LINX: string[]; FLORACELL: string[] };
}

export interface Sugestao {
  fonte: 'LINX' | 'FLORACELL';
  registro_id: string;
  motivo: string;
}

export interface Resultado {
  /** Estável entre execuções: é por ela que se sabe o que mudou. */
  chave: string;
  status: Status;
  etapa: Etapa;
  origem: Origem;
  motivos: string[];
  observacoes: string[];
  erro_operacional: ErroOperacional | null;

  protocolo: string | null;     // como veio (original)
  chave_comparacao: string | null;
  venda: string | null;
  filial: string | null;
  cliente: string | null;

  valor_linx_centavos: number | null;
  valor_floracell_centavos: number | null;
  diferenca_centavos: number | null;
  competencia_linx: string | null;
  competencia_floracell: string | null;

  linx_ids: string[];
  floracell_ids: string[];
  pedido_ids: string[];
  sugestoes: Sugestao[];
  /** Campos que divergem entre as fontes (para destacar na tela). */
  campos_divergentes: string[];
  /** Conciliado, mas com algo que o Financeiro deve saber (outro mês, desconto). */
  avisos: string[];
  /** Data de referência da venda (emissão Floracell ou data do pedido). */
  data_referencia: string | null;
}

export const MOTOR_VERSAO = 'motor-v3.2';
