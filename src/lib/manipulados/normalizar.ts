/**
 * Camada de normalização.
 *
 * Regra de ouro: normalizar NUNCA destrói informação. Cada função recebe o
 * valor como veio e devolve uma forma padronizada; quem chama guarda os dois
 * (original + normalizado). Identificadores são SEMPRE texto: zeros à
 * esquerda, letras, sufixos e pontuação ficam.
 */

/** Texto como veio da célula, sem nenhuma mudança. `null` para célula vazia. */
export function textoOriginal(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return numeroParaTexto(v);
  const s = String(v);
  return s === '' ? null : s;
}

/**
 * Número para texto sem notação científica e sem perder dígitos inteiros.
 * (Zeros à esquerda que o ERP já perdeu ao exportar como Number não voltam —
 * isso é registrado como alerta na leitura, não "consertado" aqui.)
 */
export function numeroParaTexto(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return BigInt(n).toString();
  return String(n);
}

/** Texto padronizado: sem espaços nas pontas, espaços internos únicos, NFC. */
export function normalizarTexto(v: string | null): string | null {
  if (v === null) return null;
  const s = v.normalize('NFC').replace(/[\s]+/g, ' ').trim();
  return s === '' ? null : s;
}

/** Remove acentos — só para COMPARAR cabeçalhos, nunca para gravar dados. */
export function semAcento(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** Cabeçalho comparável: maiúsculo, sem acento, sem espaços extras, `_` = espaço. */
export function chaveCabecalho(v: string | null): string {
  if (!v) return '';
  return semAcento(v).replace(/_/g, ' ').replace(/[\s]+/g, ' ').trim().toUpperCase();
}

/**
 * Identificador padronizado: pontas aparadas, espaços internos colapsados,
 * letras em maiúsculo. NADA é removido — nem `#`, nem `-`, nem zeros.
 */
export function normalizarIdentificador(v: string | null): string | null {
  const t = normalizarTexto(v);
  return t === null ? null : t.toUpperCase();
}

export type FormatoProtocolo =
  | 'VAZIO'
  | 'HASH_NUMERICO'          // #60205
  | 'NUMERICO'               // 3357918
  | 'NUMERICO_COM_SUFIXO'    // 3357918-F, 328904C, 2368458 F
  | 'SUSPEITO_PLACEHOLDER'   // 0, 1, 11111, 123456
  | 'TEXTO'                  // nome de pessoa digitado no campo
  | 'MISTO';                 // 232 ORÇ 3370547

/**
 * Classifica a FORMA do identificador. Não presume a origem (site x venda):
 * isso é decisão da Fase 2, com regra homologada.
 */
export function classificarProtocolo(normalizado: string | null): FormatoProtocolo {
  if (normalizado === null) return 'VAZIO';
  const s = normalizado;
  if (/^(\d)\1*$/.test(s) || /^0+$/.test(s) || s === '12345' || s === '123456') {
    return 'SUSPEITO_PLACEHOLDER';
  }
  if (/^#\d+$/.test(s)) return 'HASH_NUMERICO';
  if (/^\d+$/.test(s)) return 'NUMERICO';
  if (/^\d+[\s\-./]*[A-Z]{1,3}$/.test(s)) return 'NUMERICO_COM_SUFIXO';
  if (/^[\p{L} .'-]+$/u.test(s)) return 'TEXTO';
  return 'MISTO';
}

/**
 * A maior sequência de dígitos (4+), como campo AUXILIAR de busca.
 * Não substitui o identificador; só ajuda a Fase 2 a encontrar candidatos.
 */
export function digitosPrincipais(normalizado: string | null): string | null {
  if (!normalizado) return null;
  const grupos = normalizado.match(/\d+/g) ?? [];
  let melhor: string | null = null;
  for (const g of grupos) if (g.length >= 4 && (!melhor || g.length > melhor.length)) melhor = g;
  return melhor;
}

/**
 * Valor monetário em centavos (inteiro). Aceita número da planilha ou texto
 * em formato brasileiro ("1.234,56") ou com ponto decimal ("136.000000").
 * Devolve `null` quando não dá para ler com segurança.
 */
export function valorParaCentavos(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) : null;
  let s = String(v).replace(/R\$|\s/g, ''); // \s cobre também o espaço não separável
  if (s === '') return null;
  const negativo = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[()-]/g, '');
  if (!/^[\d.,]+$/.test(s)) return null;
  const ultVirg = s.lastIndexOf(',');
  const ultPonto = s.lastIndexOf('.');
  if (ultVirg > ultPonto) s = s.replace(/\./g, '').replace(',', '.');      // 1.234,56
  else if (ultPonto > ultVirg && ultVirg >= 0) s = s.replace(/,/g, '');    // 1,234.56
  else if (ultVirg === -1 && (s.match(/\./g) ?? []).length > 1) return null; // 1.234.567 ambíguo
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round((negativo ? -n : n) * 100);
}

/** Número decimal genérico (quantidade, percentual). */
export function paraNumero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const c = valorParaCentavos(v);
  return c === null ? null : c / 100;
}

const DIA_MS = 86_400_000;

/** Data serial do Excel para ISO (yyyy-mm-dd). Respeita o sistema 1904. */
export function serialParaData(serial: number, sistema1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const base = sistema1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const d = new Date(base + Math.floor(serial) * DIA_MS);
  const ano = d.getUTCFullYear();
  if (ano < 1990 || ano > 2100) return null;
  return d.toISOString().slice(0, 10);
}

/** Fração de dia do Excel para HH:MM:SS. */
export function fracaoParaHora(fracao: number): string | null {
  if (!Number.isFinite(fracao) || fracao < 0) return null;
  const seg = Math.round((fracao % 1) * 86400);
  const h = Math.floor(seg / 3600) % 24;
  const m = Math.floor((seg % 3600) / 60);
  const s = seg % 60;
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
}

/** "31/10/2026" → "2026-10-31", validando que a data existe. */
export function dataBrParaIso(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

/** Data de célula: serial numérico, texto dd/mm/aaaa ou ISO. */
export function paraData(v: unknown, sistema1904 = false): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return serialParaData(v, sistema1904);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return dataBrParaIso(s);
}

/** Procura "dd/mm/aaaa <sep> dd/mm/aaaa" num texto livre (cabeçalho do relatório). */
export function extrairPeriodo(texto: string): { inicio: string; fim: string } | null {
  const m = texto.match(/(\d{1,2}\/\d{1,2}\/\d{4})\s*(?:à|a|ate|até|-)\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (!m) return null;
  const inicio = dataBrParaIso(m[1]);
  const fim = dataBrParaIso(m[2]);
  return inicio && fim ? { inicio, fim } : null;
}
