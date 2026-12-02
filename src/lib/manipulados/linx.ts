import type { Celula, Planilha } from './planilha.ts';
import { brl, linhaVaziaTexto } from './util.ts';
import { LAYOUT_LINX } from './layouts.ts';
import {
  classificarProtocolo, digitosPrincipais, extrairPeriodo, normalizarIdentificador,
  normalizarTexto, paraNumero, textoOriginal, valorParaCentavos,
} from './normalizar.ts';
import { escolherAbaDetalhe } from './abas.ts';
import {
  celula, contarDuplicidades,
  type Ocorrencia, type RegistroLinx, type ResultadoLeitura,
} from './tipos.ts';

const ehTotais = (l: Celula[]) => typeof l[0]?.v === 'string' && /^totais?$/i.test(String(l[0].v).trim());

export function lerLinx(planilha: Planilha): ResultadoLeitura<RegistroLinx> {
  const ocorrencias: Ocorrencia[] = [];
  const arquivo = (codigo: string, mensagem: string, nivel: 'ERRO' | 'ALERTA' = 'ERRO') =>
    ocorrencias.push({ linha_origem: null, nivel, codigo, coluna: null, valor_original: null, mensagem });

  const escolha = escolherAbaDetalhe(planilha, LAYOUT_LINX);
  const abas = escolha.abas;
  ocorrencias.push(...escolha.erros);
  if (!escolha.escolhida) {
    return {
      fonte: 'LINX', formato: planilha.formato, layout_versao: LAYOUT_LINX.versao, aba: null, abas,
      periodo_declarado: null, periodo_observado: null, metadados: {}, registros: [], ocorrencias,
      contagem: { total: 0, validas: 0, invalidas: 0, vazias: 0, possiveis_duplicidades: 0 }, bloqueante: true,
    };
  }
  const { aba, cab } = escolha.escolhida;
  const { mapa, nomes, indice } = cab;

  // Metadados acima do cabeçalho.
  const metadados: Record<string, unknown> = {};
  let periodo: { inicio: string; fim: string } | null = null;
  for (let i = 0; i < indice; i++) {
    for (const c of aba.linhas[i]) {
      if (typeof c.v !== 'string') continue;
      const t = c.v;
      if (!metadados.titulo) metadados.titulo = normalizarTexto(t);
      periodo ??= extrairPeriodo(t);
      const form = t.match(/Formul[áa]rio\.?:\s*([^\r\n]+)/i);
      if (form) metadados.formulario = form[1].trim();
      const dh = t.match(/Data\/Hora\.?:\s*([^\r\n]+)/i);
      if (dh) metadados.gerado_em = dh[1].trim();
    }
  }
  if (!periodo) arquivo('PERIODO_NAO_IDENTIFICADO', 'Período da consulta não encontrado no cabeçalho do relatório.', 'ALERTA');

  const registros: RegistroLinx[] = [];
  let vazias = 0;
  let totais: { qt: number | null; valor: number | null; linha: number } | null = null;
  let cdEmpAtual: string | null = null;
  let linhasAposTotais = 0;
  let protocolosNumericos = 0;

  for (let i = indice + 1; i < aba.linhas.length; i++) {
    const linha = aba.linhas[i];
    const nLinha = aba.primeiraLinha + i;
    if (totais) { if (!linhaVaziaTexto(linha)) linhasAposTotais++; continue; } // rodapé
    if (linhaVaziaTexto(linha)) { vazias++; continue; }
    if (ehTotais(linha)) {
      totais = {
        qt: paraNumero(celula(linha, mapa.qt).v),
        valor: valorParaCentavos(celula(linha, mapa.valor).v),
        linha: nLinha,
      };
      continue;
    }

    const original: Record<string, string | null> = {};
    nomes.forEach((n, idx) => { if (n) original[n] = textoOriginal(linha[idx]?.v ?? null); });

    const cProt = celula(linha, mapa.protocolo);
    const protocolo_original = textoOriginal(cProt.v);
    const protocolo_normalizado = normalizarIdentificador(protocolo_original);
    const protocolo_formato = classificarProtocolo(protocolo_normalizado);

    const cd_emp_original = textoOriginal(celula(linha, mapa.cd_emp).v);
    if (cd_emp_original !== null) cdEmpAtual = normalizarIdentificador(cd_emp_original);

    const nr_ecf_original = textoOriginal(celula(linha, mapa.nr_ecf).v);
    const cd_filial_original = textoOriginal(celula(linha, mapa.cd_filial).v);
    const qt_original = textoOriginal(celula(linha, mapa.qt).v);
    const valor_original = textoOriginal(celula(linha, mapa.valor).v);
    const qt = paraNumero(celula(linha, mapa.qt).v);
    const valor_centavos = valorParaCentavos(celula(linha, mapa.valor).v);

    const alertas: string[] = [];
    const erro = (codigo: string, coluna: string, v: string | null, mensagem: string) =>
      ocorrencias.push({ linha_origem: nLinha, nivel: 'ERRO', codigo, coluna, valor_original: v, mensagem });
    const alerta = (codigo: string, coluna: string | null, v: string | null, mensagem: string) => {
      alertas.push(codigo);
      ocorrencias.push({ linha_origem: nLinha, nivel: 'ALERTA', codigo, coluna, valor_original: v, mensagem });
    };

    let valido = true;
    if (nr_ecf_original === null) { valido = false; erro('NR_ECF_VAZIO', 'Nr_ecf', null, 'Número do cupom (Nr_ecf) vazio.'); }
    if (cd_filial_original === null) { valido = false; erro('FILIAL_VAZIA', 'Cd_filial', null, 'Filial (Cd_filial) vazia.'); }
    if (valor_centavos === null) { valido = false; erro('VALOR_INVALIDO', 'Vlr_it', valor_original, 'Valor (Vlr_it) vazio ou ilegível.'); }
    if (qt_original !== null && qt === null) { valido = false; erro('QUANTIDADE_INVALIDA', 'Qt_it', qt_original, 'Quantidade ilegível.'); }

    if (protocolo_formato === 'VAZIO') alerta('PROTOCOLO_VAZIO', 'Nr_protocolo_manipulado', null, 'Protocolo do manipulado não informado no Linx.');
    else if (protocolo_formato === 'SUSPEITO_PLACEHOLDER') alerta('PROTOCOLO_SUSPEITO', 'Nr_protocolo_manipulado', protocolo_original, `Protocolo "${protocolo_original}" parece preenchimento genérico.`);
    else if (protocolo_formato === 'TEXTO') alerta('PROTOCOLO_TEXTO', 'Nr_protocolo_manipulado', protocolo_original, 'Protocolo preenchido com texto (provável nome do cliente), sem número.');
    // Marcado no registro; vira UM alerta de arquivo (com a contagem) lá embaixo.
    if (cProt.t === 'n') { alertas.push('PROTOCOLO_EXPORTADO_COMO_NUMERO'); protocolosNumericos++; }

    const nr_ecf = normalizarIdentificador(nr_ecf_original);
    const cd_filial = normalizarIdentificador(cd_filial_original);

    registros.push({
      linha_origem: nLinha,
      cd_emp_original, cd_emp: cdEmpAtual,
      protocolo_original, protocolo_normalizado, protocolo_formato,
      protocolo_digitos: digitosPrincipais(protocolo_normalizado),
      nr_ecf_original, nr_ecf, cd_filial_original, cd_filial,
      qt_original, qt, valor_original, valor_centavos,
      valido, alertas,
      chave_duplicidade: valido ? [cd_filial, nr_ecf, protocolo_normalizado ?? '', valor_centavos, qt].join('|') : null,
      original,
    });
  }

  if (linhasAposTotais > 0) {
    metadados.linhas_rodape = linhasAposTotais;
  }
  if (protocolosNumericos > 0) {
    arquivo('PROTOCOLO_EXPORTADO_COMO_NUMERO',
      `${protocolosNumericos} protocolo(s) vieram do Linx como NÚMERO, não texto: zeros à esquerda, se existiam, já foram perdidos na exportação do ERP.`,
      'ALERTA');
  }

  const possiveis_duplicidades = contarDuplicidades(registros, 'POSSIVEL_DUPLICIDADE');
  for (const r of registros) {
    if (r.alertas.includes('POSSIVEL_DUPLICIDADE')) {
      ocorrencias.push({ linha_origem: r.linha_origem, nivel: 'ALERTA', codigo: 'POSSIVEL_DUPLICIDADE',
        coluna: null, valor_original: r.chave_duplicidade,
        mensagem: 'Mesma filial, cupom, protocolo, quantidade e valor em mais de uma linha.' });
    }
  }

  // Conferência com a linha "Totais" do próprio relatório.
  const somaQt = registros.reduce((a, r) => a + (r.qt ?? 0), 0);
  const somaValor = registros.reduce((a, r) => a + (r.valor_centavos ?? 0), 0);
  if (totais) {
    metadados.totais_relatorio = { qt: totais.qt, valor_centavos: totais.valor, linha: totais.linha };
    if (totais.valor !== null && totais.valor !== somaValor) {
      arquivo('TOTAIS_DIVERGENTES', `Soma dos valores (${brl(somaValor)}) difere da linha "Totais" do relatório (${brl(totais.valor)}).`, 'ALERTA');
    }
    if (totais.qt !== null && Math.abs(totais.qt - somaQt) > 1e-6) {
      arquivo('TOTAIS_DIVERGENTES', `Soma das quantidades (${somaQt}) difere da linha "Totais" (${totais.qt}).`, 'ALERTA');
    }
  } else {
    arquivo('TOTAIS_AUSENTES', 'Linha "Totais" não encontrada: não foi possível conferir se o arquivo está completo.', 'ALERTA');
  }
  metadados.soma_valor_centavos = somaValor;
  metadados.soma_qt = somaQt;

  const invalidas = registros.filter((r) => !r.valido).length;
  return {
    fonte: 'LINX', formato: planilha.formato, layout_versao: LAYOUT_LINX.versao, aba: aba.nome, abas,
    periodo_declarado: periodo, periodo_observado: null, metadados, registros, ocorrencias,
    contagem: { total: registros.length, validas: registros.length - invalidas, invalidas, vazias, possiveis_duplicidades },
    bloqueante: registros.length === 0 || ocorrencias.some((o) => o.linha_origem === null && o.nivel === 'ERRO'),
  };
}
