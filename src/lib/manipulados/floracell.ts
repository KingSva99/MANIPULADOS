import type { Planilha } from './planilha.ts';
import { brl, dataBr, linhaVaziaTexto } from './util.ts';
import { LAYOUT_FLORACELL } from './layouts.ts';
import { escolherAbaDetalhe } from './abas.ts';
import {
  extrairPeriodo, fracaoParaHora, normalizarIdentificador, normalizarTexto, paraData,
  paraNumero, textoOriginal, valorParaCentavos,
} from './normalizar.ts';
import {
  celula, contarDuplicidades, type Ocorrencia, type RegistroFloracell, type ResultadoLeitura,
} from './tipos.ts';

/**
 * Filial dentro do convênio: "Kalug 001 AS 2174 (Boleto) 944808" → original
 * "001", normalizada "1" (para comparar com Cd_filial do Linx). O original
 * fica guardado; a regra é registrada nos metadados do lote.
 */
export const REGRA_FILIAL_CONVENIO = 'Primeiro número após a primeira palavra do convênio (ex.: "Kalug 001 …" → 001 → 1).';

export function filialDoConvenio(convenio: string | null): { original: string; normalizada: string } | null {
  if (!convenio) return null;
  const m = convenio.match(/^\s*\S+\s+(\d{1,4})\b/);
  if (!m) return null;
  return { original: m[1], normalizada: String(Number(m[1])) };
}

export function lerFloracell(planilha: Planilha): ResultadoLeitura<RegistroFloracell> {
  const ocorrencias: Ocorrencia[] = [];
  const arquivo = (codigo: string, mensagem: string, nivel: 'ERRO' | 'ALERTA' = 'ERRO') =>
    ocorrencias.push({ linha_origem: null, nivel, codigo, coluna: null, valor_original: null, mensagem });

  const escolha = escolherAbaDetalhe(planilha, LAYOUT_FLORACELL);
  const abas = escolha.abas;
  ocorrencias.push(...escolha.erros);
  if (!escolha.escolhida) {
    return {
      fonte: 'FLORACELL', formato: planilha.formato, layout_versao: LAYOUT_FLORACELL.versao, aba: null, abas,
      periodo_declarado: null, periodo_observado: null, metadados: {}, registros: [], ocorrencias,
      contagem: { total: 0, validas: 0, invalidas: 0, vazias: 0, possiveis_duplicidades: 0 }, bloqueante: true,
    };
  }

  const { aba, cab } = escolha.escolhida;
  const { mapa, nomes, indice } = cab;
  const s1904 = planilha.sistema1904;

  const metadados: Record<string, unknown> = { regra_filial_convenio: REGRA_FILIAL_CONVENIO };
  let periodo: { inicio: string; fim: string } | null = null;
  for (let i = 0; i < indice; i++) {
    for (const c of aba.linhas[i]) if (typeof c.v === 'string') periodo ??= extrairPeriodo(c.v);
  }
  if (!periodo) arquivo('PERIODO_NAO_IDENTIFICADO', 'Período ("DE … ATE …") não encontrado acima do cabeçalho.', 'ALERTA');

  const registros: RegistroFloracell[] = [];
  let vazias = 0;
  let linhasDeTotal = 0;

  for (let i = indice + 1; i < aba.linhas.length; i++) {
    const linha = aba.linhas[i];
    const nLinha = aba.primeiraLinha + i;
    if (linhaVaziaTexto(linha)) { vazias++; continue; }

    const v = (campo: string) => celula(linha, mapa[campo]).v;
    const txt = (campo: string) => textoOriginal(v(campo));

    // Linha de total/subtotal (sem venda, sem convênio, mas com valores): não é venda.
    const primeira = textoOriginal(linha[0]?.v ?? null) ?? '';
    if ((txt('venda') === null && txt('convenio') === null && txt('cliente') === null) || /^total/i.test(primeira.trim())) {
      linhasDeTotal++;
      ocorrencias.push({ linha_origem: nLinha, nivel: 'ALERTA', codigo: 'LINHA_DE_TOTAL_IGNORADA', coluna: null,
        valor_original: primeira || null, mensagem: 'Linha sem venda/convênio/cliente tratada como total e ignorada.' });
      continue;
    }

    const original: Record<string, string | null> = {};
    nomes.forEach((n, idx) => { if (n) original[n] = textoOriginal(linha[idx]?.v ?? null); });

    const alertas: string[] = [];
    let valido = true;
    const erro = (codigo: string, coluna: string, val: string | null, mensagem: string) => {
      valido = false;
      ocorrencias.push({ linha_origem: nLinha, nivel: 'ERRO', codigo, coluna, valor_original: val, mensagem });
    };
    const alerta = (codigo: string, coluna: string | null, val: string | null, mensagem: string) => {
      alertas.push(codigo);
      ocorrencias.push({ linha_origem: nLinha, nivel: 'ALERTA', codigo, coluna, valor_original: val, mensagem });
    };

    const convenio_original = txt('convenio');
    const cliente_original = txt('cliente');
    const venda_original = txt('venda');
    const emissao_original = txt('emissao');
    const previsao_original = txt('previsao_entrega');
    const hora_original = txt('hora');
    const bruto_original = txt('valor_bruto');
    const liq_original = txt('valor_liquido');
    const totliq_original = txt('valor_total_liquido');
    const desc_original = txt('desconto_aplicado');
    const ecom_original = txt('pedido_ecommerce');
    const origem_original = txt('origem');

    const emissao = paraData(v('emissao'), s1904);
    const previsao_entrega = paraData(v('previsao_entrega'), s1904);
    const hv = v('hora');
    const hora = typeof hv === 'number' ? fracaoParaHora(hv) : normalizarTexto(hora_original);
    const valor_bruto_centavos = valorParaCentavos(v('valor_bruto'));
    const valor_liquido_centavos = valorParaCentavos(v('valor_liquido'));
    const valor_total_liquido_centavos = valorParaCentavos(v('valor_total_liquido'));
    const desconto_aplicado = paraNumero(v('desconto_aplicado'));

    if (venda_original === null) erro('VENDA_VAZIA', 'VENDA', null, 'Número da venda vazio.');
    if (emissao === null) erro('EMISSAO_INVALIDA', 'EMISSAO', emissao_original, 'Data de emissão vazia ou inválida.');
    if (valor_bruto_centavos === null) erro('VALOR_INVALIDO', 'VALOR BRUTO', bruto_original, 'Valor bruto vazio ou ilegível.');
    if (valor_liquido_centavos === null) erro('VALOR_INVALIDO', 'VALOR LIQUIDO', liq_original, 'Valor líquido vazio ou ilegível.');
    if (valor_total_liquido_centavos === null) erro('VALOR_INVALIDO', 'VALOR TOTAL LIQUIDO', totliq_original, 'Valor total líquido vazio ou ilegível.');
    if (previsao_original !== null && previsao_entrega === null) alerta('PREVISAO_INVALIDA', 'PREVISAO ENTREGA', previsao_original, 'Previsão de entrega ilegível.');

    if (convenio_original === null) alerta('CONVENIO_VAZIO', 'CONVENIO', null, 'Convênio vazio.');
    if (cliente_original === null) alerta('CLIENTE_VAZIO', 'CLIENTE', null, 'Cliente vazio.');

    const filial = filialDoConvenio(convenio_original);
    if (convenio_original !== null && !filial) {
      alerta('FILIAL_NAO_IDENTIFICADA', 'CONVENIO', convenio_original, 'Não foi possível extrair a filial do convênio.');
    }

    if (emissao && periodo && (emissao < periodo.inicio || emissao > periodo.fim)) {
      alerta('FORA_DO_PERIODO', 'EMISSAO', emissao, `Emissão ${dataBr(emissao)} fora do período declarado (${dataBr(periodo.inicio)} a ${dataBr(periodo.fim)}).`);
    }
    if (valor_bruto_centavos !== null && valor_liquido_centavos !== null && valor_liquido_centavos > valor_bruto_centavos) {
      alerta('LIQUIDO_MAIOR_QUE_BRUTO', 'VALOR LIQUIDO', liq_original, 'Valor líquido maior que o bruto.');
    }
    // Informativo: a relação entre líquido e total líquido NÃO é presumida, só observada.
    if (valor_liquido_centavos !== null && valor_total_liquido_centavos !== null && desconto_aplicado !== null) {
      const esperado = Math.round(valor_liquido_centavos * (1 - desconto_aplicado / 100));
      if (Math.abs(esperado - valor_total_liquido_centavos) > 10) {
        alerta('TOTAL_LIQUIDO_FORA_DO_PADRAO', 'VALOR TOTAL LIQUIDO', totliq_original,
          `Total líquido ${brl(valor_total_liquido_centavos)} difere de líquido × (1 − ${desconto_aplicado}%) = ${brl(esperado)}.`);
      }
    }

    const venda = normalizarIdentificador(venda_original);
    registros.push({
      linha_origem: nLinha,
      vendedor: normalizarTexto(txt('vendedor')),
      convenio_original, convenio_normalizado: normalizarTexto(convenio_original),
      filial_convenio_original: filial?.original ?? null, filial_convenio: filial?.normalizada ?? null,
      cliente_original, cliente_normalizado: normalizarTexto(cliente_original),
      venda_original, venda,
      previsao_entrega_original: previsao_original, previsao_entrega,
      emissao_original, emissao, hora_original, hora,
      valor_bruto_original: bruto_original, valor_bruto_centavos,
      valor_liquido_original: liq_original, valor_liquido_centavos,
      valor_total_liquido_original: totliq_original, valor_total_liquido_centavos,
      desconto_aplicado_original: desc_original, desconto_aplicado,
      pedido_ecommerce_original: ecom_original, pedido_ecommerce: normalizarIdentificador(ecom_original),
      origem_original, origem: normalizarIdentificador(origem_original),
      valido, alertas,
      chave_duplicidade: venda ? `${filial?.normalizada ?? ''}|${venda}` : null,
      original,
    });
  }

  const possiveis_duplicidades = contarDuplicidades(registros, 'POSSIVEL_DUPLICIDADE');
  for (const r of registros) {
    if (r.alertas.includes('POSSIVEL_DUPLICIDADE')) {
      ocorrencias.push({ linha_origem: r.linha_origem, nivel: 'ALERTA', codigo: 'POSSIVEL_DUPLICIDADE', coluna: 'VENDA',
        valor_original: r.venda_original, mensagem: 'Mesmo número de venda e filial em mais de uma linha.' });
    }
  }

  const datas = registros.map((r) => r.emissao).filter((d): d is string => d !== null).sort();
  const periodo_observado = datas.length ? { inicio: datas[0], fim: datas[datas.length - 1] } : null;

  metadados.linhas_de_total_ignoradas = linhasDeTotal;
  metadados.soma_valor_bruto_centavos = registros.reduce((a, r) => a + (r.valor_bruto_centavos ?? 0), 0);
  metadados.soma_valor_liquido_centavos = registros.reduce((a, r) => a + (r.valor_liquido_centavos ?? 0), 0);
  metadados.soma_valor_total_liquido_centavos = registros.reduce((a, r) => a + (r.valor_total_liquido_centavos ?? 0), 0);

  const invalidas = registros.filter((r) => !r.valido).length;
  return {
    fonte: 'FLORACELL', formato: planilha.formato, layout_versao: LAYOUT_FLORACELL.versao, aba: aba.nome, abas,
    periodo_declarado: periodo, periodo_observado, metadados, registros, ocorrencias,
    contagem: { total: registros.length, validas: registros.length - invalidas, invalidas, vazias, possiveis_duplicidades },
    bloqueante: registros.length === 0 || ocorrencias.some((o) => o.linha_origem === null && o.nivel === 'ERRO'),
  };
}
