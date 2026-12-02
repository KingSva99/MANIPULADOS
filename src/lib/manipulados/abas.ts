import type { Aba, Planilha } from './planilha.ts';
import { acharCabecalho, type AbaInspecionada, type CabecalhoEncontrado, type Layout, type Ocorrencia } from './tipos.ts';

export interface EscolhaDeAba {
  abas: AbaInspecionada[];
  escolhida: { aba: Aba; cab: CabecalhoEncontrado } | null;
  erros: Ocorrencia[];
}

const erroArquivo = (codigo: string, mensagem: string): Ocorrencia =>
  ({ linha_origem: null, nivel: 'ERRO', codigo, coluna: null, valor_original: null, mensagem });

/**
 * Inspeciona TODAS as abas. Só a aba com o cabeçalho completo do layout é
 * tratada como detalhe; abas de resumo, gráficos ou vazias são registradas
 * como IGNORADA e nunca viram vendas.
 */
export function escolherAbaDetalhe(planilha: Planilha, layout: Layout): EscolhaDeAba {
  const candidatas = planilha.abas.map((aba) => ({ aba, cab: acharCabecalho(aba, layout) }));
  const detalhe = candidatas.filter((c) => c.cab && c.cab.faltando.length === 0);

  const abas: AbaInspecionada[] = candidatas.map(({ aba, cab }) => {
    const ok = detalhe.some((d) => d.aba === aba);
    return {
      nome: aba.nome,
      linhas: aba.linhas.length,
      classificacao: ok ? 'DETALHE' : 'IGNORADA',
      motivo: ok
        ? 'Cabeçalho de registros detalhados encontrado.'
        : cab && Object.keys(cab.mapa).length > 0
          ? `Faltam colunas: ${cab.faltando.map((f) => f.cabecalhos[0]).join(', ')}`
          : 'Sem cabeçalho de detalhe (aba de resumo ou vazia).',
    };
  });

  if (detalhe.length === 1) return { abas, escolhida: { aba: detalhe[0].aba, cab: detalhe[0].cab! }, erros: [] };

  if (detalhe.length > 1) {
    return {
      abas, escolhida: null,
      erros: [erroArquivo('MULTIPLAS_ABAS_DETALHE',
        `Mais de uma aba com registros detalhados (${detalhe.map((d) => d.aba.nome).join(', ')}). ` +
        'Não é possível saber qual é a oficial; envie um arquivo com uma aba de detalhe.')],
    };
  }

  // Nenhuma completa: aponta o que falta na aba mais parecida.
  const melhor = candidatas
    .filter((c) => c.cab && Object.keys(c.cab.mapa).length > 0)
    .sort((a, b) => Object.keys(b.cab!.mapa).length - Object.keys(a.cab!.mapa).length)[0];

  if (!melhor) {
    const esperadas = layout.colunas.filter((c) => c.obrigatoria).map((c) => c.cabecalhos[0]).join(', ');
    return { abas, escolhida: null, erros: [erroArquivo('CABECALHO_NAO_ENCONTRADO',
      `Cabeçalho não encontrado em nenhuma aba. Colunas esperadas: ${esperadas}.`)] };
  }
  return {
    abas, escolhida: null,
    erros: melhor.cab!.faltando.map((f) => erroArquivo('COLUNA_OBRIGATORIA_AUSENTE',
      `Coluna obrigatória ausente: ${f.cabecalhos[0]} (aba "${melhor.aba.nome}").`)),
  };
}
