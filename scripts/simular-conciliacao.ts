/**
 * Roda o motor nos arquivos locais, sem banco. Uso:
 * node scripts/simular-conciliacao.ts 2026-10-01 linx.xls floracell.xlsx [janela]
 */
import { readFileSync } from 'node:fs';
import { prepararImportacao } from '../src/lib/manipulados/importar.ts';
import { conciliar, resumir } from '../src/lib/manipulados/conciliacao/motor.ts';
import { CONFIG_PADRAO } from '../src/lib/manipulados/conciliacao/tipos.ts';
import type { RegistroFloracell, RegistroLinx } from '../src/lib/manipulados/tipos.ts';

const [comp, cl, cf, jan] = process.argv.slice(2);
const L = await prepararImportacao('LINX', comp, { nome: 'l.xls', bytes: new Uint8Array(readFileSync(cl)) });
const F = await prepararImportacao('FLORACELL', comp, { nome: 'f.xlsx', bytes: new Uint8Array(readFileSync(cf)) });
if (!L.ok || !F.ok) throw new Error('leitura falhou');
const linx = (L.leitura.registros as RegistroLinx[]).map((r) => ({ ...r, id: `L${r.linha_origem}`, lote_id: 'L', competencia: comp }));
const flora = (F.leitura.registros as RegistroFloracell[]).map((r) => ({ ...r, id: `F${r.linha_origem}`, lote_id: 'F', competencia: comp, cliente: r.cliente_normalizado }));
const janela = Number(jan ?? 1);
const rs = conciliar({ competencia: comp, config: { ...CONFIG_PADRAO, janela_meses: janela }, linx, floracell: flora, pedidos: [], periodos: { LINX: [comp], FLORACELL: [comp] } });
console.log('janela', janela, 'resultados', rs.length, resumir(rs));
const ops: Record<string, number> = {};
for (const r of rs) if (r.erro_operacional) ops[r.erro_operacional] = (ops[r.erro_operacional] ?? 0) + 1;
console.log('erros operacionais', ops);
console.log('com sugestão', rs.filter((r) => r.sugestoes.length).length);
for (const s of ['CONFLITO_VINCULO', 'DUPLICIDADE_POTENCIAL', 'PENDENTE_VINCULO_SAAS']) {
  console.log(s, rs.filter((r) => r.status === s).slice(0, 3).map((r) => r.motivos[0]));
}
const ids = rs.flatMap((r) => [...r.linx_ids, ...r.floracell_ids]);
console.log('cada registro em 1 resultado:', new Set(ids).size === ids.length, 'cobertura linx', rs.flatMap((r) => r.linx_ids).length, '/', linx.length, 'flora', rs.flatMap((r) => r.floracell_ids).length, '/', flora.length);
