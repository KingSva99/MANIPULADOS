import type { ErroOperacional } from './tipos.ts';

/**
 * Chave de comparação do protocolo do Linx — regras homologadas em 25/11/2026:
 *
 * 1. "#60205" é protocolo do site; o "#" não conta → "60205".
 * 2. Número puro é o número da VENDA da Floracell (ou protocolo, se a SaaS disser).
 * 3. Letra no fim é irrelevante: "3357918-F" → "3357918".
 *    Texto junto ao número também (homologado): "3373070-T-DAPHINE", "REQ 3359654C",
 *    "ORÇAMENTO 3369037" → só o número. Só com UM número; com dois é irregular.
 * 4. Vazio, nome, genérico (0, 1, 11111) ou texto com mais de um número é ERRO
 *    OPERACIONAL: não tem chave e vai para a tela de Pendências.
 *
 * Zeros à esquerda NUNCA são removidos.
 */

export type ChaveLinx =
  | { ok: true; chave: string; tipo: 'PROTOCOLO_SITE' | 'NUMERO'; regra: string }
  | { ok: false; erro: ErroOperacional; motivo: string };

const MIN_DIGITOS = 4;

export function chaveDoProtocoloLinx(normalizado: string | null, formato: string, aceitarSufixoTextual: boolean): ChaveLinx {
  if (!normalizado || formato === 'VAZIO') {
    return { ok: false, erro: 'PROTOCOLO_VAZIO', motivo: 'Protocolo do manipulado não informado no Linx.' };
  }
  if (formato === 'SUSPEITO_PLACEHOLDER') {
    return { ok: false, erro: 'PROTOCOLO_GENERICO', motivo: `Protocolo genérico "${normalizado}" (preenchimento para passar a venda).` };
  }
  if (formato === 'TEXTO') {
    return { ok: false, erro: 'PROTOCOLO_NOME', motivo: `Protocolo preenchido com nome ("${normalizado}"), sem número.` };
  }
  if (formato === 'HASH_NUMERICO') {
    return { ok: true, chave: normalizado.slice(1), tipo: 'PROTOCOLO_SITE', regra: '"#" do protocolo do site desconsiderado' };
  }
  if (formato === 'NUMERICO') {
    if (normalizado.length < MIN_DIGITOS) {
      return { ok: false, erro: 'PROTOCOLO_GENERICO', motivo: `Número curto demais para ser venda ou protocolo ("${normalizado}").` };
    }
    return { ok: true, chave: normalizado, tipo: 'NUMERO', regra: 'número como veio' };
  }
  if (formato === 'NUMERICO_COM_SUFIXO') {
    const n = normalizado.match(/^\d+/)![0];
    if (n.length < MIN_DIGITOS) return { ok: false, erro: 'PROTOCOLO_IRREGULAR', motivo: `Protocolo irregular "${normalizado}".` };
    return { ok: true, chave: n, tipo: 'NUMERO', regra: 'letra final desconsiderada' };
  }
  // MISTO: um único número (6+ dígitos) cercado só de letras e separadores.
  if (aceitarSufixoTextual) {
    const numeros = normalizado.match(/\d+/g) ?? [];
    const resto = normalizado.replace(/\d+/, '');
    if (numeros.length === 1 && numeros[0].length >= 6 && /^[\p{L}\s\-./:]*$/u.test(resto)) {
      return { ok: true, chave: numeros[0], tipo: 'NUMERO', regra: 'texto junto ao número desconsiderado' };
    }
  }
  return { ok: false, erro: 'PROTOCOLO_IRREGULAR', motivo: `Protocolo irregular "${normalizado}" (texto com mais de um número ou formato não reconhecido).` };
}

/** Protocolo da SaaS no mesmo formato da chave do Linx ("#98521" → "98521"). */
export function chaveDoProtocoloSaas(protocolo: string | null): string | null {
  if (!protocolo) return null;
  const t = protocolo.trim().toUpperCase().replace(/^#/, '');
  return t === '' ? null : t;
}

/** Número de venda comparável (só apara e põe em maiúsculo; zeros ficam). */
export function chaveDaVenda(venda: string | null): string | null {
  if (!venda) return null;
  const t = venda.trim().toUpperCase();
  return t === '' ? null : t;
}

/** Todas as sequências de 6+ dígitos de um texto (para SUGERIR, nunca confirmar). */
export function numerosNoTexto(texto: string | null): string[] {
  return texto ? (texto.match(/\d{6,}/g) ?? []) : [];
}
