/**
 * Lê um arquivo e mostra o resumo da validação. NÃO grava nada.
 * Uso: node scripts/inspecionar.ts LINX|FLORACELL 2026-10-01 caminho.xls
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { prepararImportacao } from '../src/lib/manipulados/importar.ts';
import type { Fonte } from '../src/lib/manipulados/tipos.ts';

const [fonte, comp, caminho] = process.argv.slice(2);
const prep = await prepararImportacao(fonte as Fonte, comp, {
  nome: basename(caminho), bytes: new Uint8Array(readFileSync(caminho)),
});
if (!prep.ok) {
  console.log(prep.ocorrencias);
  process.exit(1);
}
const l = prep.leitura;
console.log({
  arquivo: prep.arquivo, aba: l.aba, abas: l.abas, periodo: l.periodo_declarado,
  observado: l.periodo_observado, contagem: l.contagem, bloqueante: l.bloqueante, metadados: l.metadados,
});
const porCodigo: Record<string, number> = {};
for (const o of l.ocorrencias) porCodigo[`${o.nivel}:${o.codigo}`] = (porCodigo[`${o.nivel}:${o.codigo}`] ?? 0) + 1;
console.log(porCodigo);
console.log(l.ocorrencias.filter((o) => o.linha_origem === null));
if (fonte === 'LINX') {
  const f: Record<string, number> = {};
  for (const r of l.registros as { protocolo_formato: string }[]) f[r.protocolo_formato] = (f[r.protocolo_formato] ?? 0) + 1;
  console.log('formatos de protocolo', f);
}
console.log('payload ~', Math.round(JSON.stringify(l.registros).length / 1024), 'KB');
