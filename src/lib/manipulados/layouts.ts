import type { Layout } from './tipos.ts';

/**
 * Layouts identificados nos arquivos reais (outubro/2026).
 * Versionados: se o relatório mudar, cria-se uma versão nova — a antiga
 * continua registrada nos lotes que a usaram.
 */

export const LAYOUT_LINX: Layout = {
  fonte: 'LINX',
  versao: 'linx-protocolo-manipulados-v1',
  nome: 'Linx — Relatório de protocolo de produtos manipulados (PROTOCOLO_PRODUTOS_MANIPULADOS)',
  colunas: [
    { campo: 'cd_emp', cabecalhos: ['Cd_emp'], obrigatoria: false,
      descricao: 'Código da empresa. Vem só na primeira linha do grupo; as demais herdam.' },
    { campo: 'protocolo', cabecalhos: ['Nr_protocolo_manipulado'], obrigatoria: true,
      descricao: 'Campo livre digitado no PDV: pode ser protocolo do site, número da venda Floracell, nome ou vazio.' },
    { campo: 'nr_ecf', cabecalhos: ['Nr_ecf'], obrigatoria: true,
      descricao: 'Número do cupom/venda no Linx.' },
    { campo: 'cd_filial', cabecalhos: ['Cd_filial'], obrigatoria: true,
      descricao: 'Código da filial (1, 2, … 14, 501, 502, 503).' },
    { campo: 'qt', cabecalhos: ['Qt_it'], obrigatoria: false,
      descricao: 'Quantidade do item.' },
    { campo: 'valor', cabecalhos: ['Vlr_it'], obrigatoria: true,
      descricao: 'Valor do item no Linx (R$).' },
  ],
  observacoes: [
    'Formato real: SpreadsheetML 2003 (XML) salvo com extensão .xls.',
    'Uma única aba; título e "Período consulta" acima do cabeçalho.',
    'Linha "Totais" ao final (conferida contra a soma) e rodapé "www.itecgyn.com.br" — não são vendas.',
    'Não há colunas de data, cliente nem número de venda separado: o período vem só do cabeçalho.',
  ],
};

export const LAYOUT_FLORACELL: Layout = {
  fonte: 'FLORACELL',
  versao: 'floracell-vendas-convenio-v1',
  nome: 'Floracell — Relatório de vendas por convênio (Excel mensal)',
  colunas: [
    { campo: 'vendedor', cabecalhos: ['VENDEDOR'], obrigatoria: false, descricao: 'Vendedor.' },
    { campo: 'convenio', cabecalhos: ['CONVENIO', 'CONVÊNIO'], obrigatoria: true,
      descricao: 'Convênio. Contém a filial: "Kalug 001 AS 2174 (Boleto) 944808".' },
    { campo: 'cliente', cabecalhos: ['CLIENTE'], obrigatoria: true, descricao: 'Cliente (ou pet - tutor).' },
    { campo: 'venda', cabecalhos: ['VENDA'], obrigatoria: true, descricao: 'Número da venda na Floracell.' },
    { campo: 'previsao_entrega', cabecalhos: ['PREVISAO ENTREGA', 'PREVISÃO ENTREGA'], obrigatoria: false,
      descricao: 'Previsão de entrega (data serial do Excel).' },
    { campo: 'emissao', cabecalhos: ['EMISSAO', 'EMISSÃO'], obrigatoria: true,
      descricao: 'Data de emissão (data serial do Excel).' },
    { campo: 'hora', cabecalhos: ['HORA'], obrigatoria: false, descricao: 'Hora (fração do dia).' },
    { campo: 'valor_bruto', cabecalhos: ['VALOR BRUTO'], obrigatoria: true, descricao: 'Valor bruto (R$).' },
    { campo: 'valor_liquido', cabecalhos: ['VALOR LIQUIDO', 'VALOR LÍQUIDO'], obrigatoria: true,
      descricao: 'Valor líquido ao cliente (R$).' },
    { campo: 'valor_total_liquido', cabecalhos: ['VALOR TOTAL LIQUIDO', 'VALOR TOTAL LÍQUIDO'], obrigatoria: true,
      descricao: 'Valor total líquido (R$). Em geral = líquido × (1 − desconto aplicado). Não é equivalente ao líquido.' },
    { campo: 'desconto_aplicado', cabecalhos: ['DESCONTO APLICADO'], obrigatoria: false,
      descricao: 'Percentual de desconto aplicado (45, 20, 0).' },
    { campo: 'pedido_ecommerce', cabecalhos: ['NRPEDIDOECOMMERCE'], obrigatoria: false,
      descricao: 'Número do pedido no e-commerce, quando houver.' },
    { campo: 'origem', cabecalhos: ['ORIGEM'], obrigatoria: false,
      descricao: 'Código de origem (0, 2, 3, 5). Significado a confirmar com a Floracell.' },
  ],
  observacoes: [
    'Formato real: XLSX com uma aba ("Planilha1").',
    'Linha 1: "DE dd/mm/aaaa ATE dd/mm/aaaa"; linha 2: cabeçalho.',
    'Datas e hora como número serial do Excel.',
    'Abas sem o cabeçalho de detalhe são ignoradas (não viram vendas).',
  ],
};

export const LAYOUTS = [LAYOUT_LINX, LAYOUT_FLORACELL];
