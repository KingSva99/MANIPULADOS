/** Fluxo completo no banco de teste: importar → conciliar (motor real) → registrar. */
import type { PGlite } from '@electric-sql/pglite';
import { conciliar, resumir } from '../../src/lib/manipulados/conciliacao/motor.ts';
import { CONFIG_PADRAO, MOTOR_VERSAO, type FloracellMotor, type LinxMotor, type PedidoMotor } from '../../src/lib/manipulados/conciliacao/tipos.ts';
import { ORG, q } from './banco.ts';

export const OUT = '2026-10-01';

export async function importar(db: PGlite, fonte: 'LINX' | 'FLORACELL', sha: string, registros: object[]) {
  const p = {
    org_id: ORG, fonte, competencia: OUT,
    arquivo: { nome_arquivo: `${fonte}.xls`, tamanho_bytes: 1, sha256: sha.repeat(64), formato: 'x', storage_path: `${ORG}/x` },
    lote: { layout_versao: 'v1', aba: 'A', periodo_inicio: OUT, periodo_fim: '2026-10-31', total_linhas: registros.length,
      linhas_validas: registros.length, linhas_invalidas: 0, linhas_vazias: 0, possiveis_duplicidades: 0, metadados: {} },
    registros, erros: [],
  };
  return (await q<{ r: { lote_id: string } }>(db, 'select mani_confirmar_importacao($1::jsonb) r', [JSON.stringify(p)]))[0].r;
}

export async function processar(db: PGlite, motivo: string) {
  const linx = (await q<LinxMotor>(db, `select r.id, r.lote_id, l.competencia::text as competencia, r.linha_origem, r.protocolo_original,
    r.protocolo_normalizado, r.protocolo_formato, r.nr_ecf, r.cd_filial, r.valor_centavos::int as valor_centavos, r.valido
    from mani_linx_registros r join mani_lotes l on l.id = r.lote_id where l.status <> 'SUBSTITUIDO'`));
  const floracell = (await q<FloracellMotor>(db, `select r.id, r.lote_id, l.competencia::text as competencia, r.linha_origem, r.venda,
    r.filial_convenio, r.cliente_normalizado as cliente, r.emissao::text as emissao, null as previsao_entrega,
    r.valor_bruto_centavos::int as valor_bruto_centavos, r.valor_liquido_centavos::int as valor_liquido_centavos,
    r.valor_total_liquido_centavos::int as valor_total_liquido_centavos, r.pedido_ecommerce, r.valido
    from mani_floracell_registros r join mani_lotes l on l.id = r.lote_id where l.status <> 'SUBSTITUIDO'`));
  const pedidos = (await q<PedidoMotor & { atualizado_em: string }>(db, `select id, canal, protocolo_site, numero_venda, filial, cliente,
    data_pedido::text as data_pedido, valor_centavos::int as valor_centavos, '${OUT}' as competencia, atualizado_em::text as atualizado_em from mani_pedidos`));
  const config = { ...CONFIG_PADRAO, janela_meses: 0 };
  const resultados = conciliar({ competencia: OUT, config, linx, floracell, pedidos, periodos: { LINX: [OUT], FLORACELL: [OUT] } });
  const impressao = JSON.stringify([linx.length, floracell.length, pedidos.map((p) => p.id + p.atualizado_em).sort()]);
  const p = { org_id: ORG, competencia: OUT, motivo, impressao, motor_versao: MOTOR_VERSAO, config, lotes: [], contagens: resumir(resultados), resultados };
  return (await q<{ r: { sem_mudanca: boolean; execucao_id: string; mudancas?: number } }>(db,
    'select mani_registrar_conciliacao($1::jsonb) r', [JSON.stringify(p)]))[0].r;
}

export const linxReg = (linha: number, protocolo: string | null, formato: string, valor: number) => ({
  linha_origem: linha, protocolo_original: protocolo, protocolo_normalizado: protocolo, protocolo_formato: formato,
  nr_ecf: String(1000 + linha), cd_filial: '1', valor_centavos: valor, valido: true, alertas: [], original: {},
});
export const floraReg = (linha: number, venda: string, liquido: number) => ({
  linha_origem: linha, venda_original: venda, venda, filial_convenio: '1', cliente_normalizado: 'X', emissao: '2026-10-05',
  valor_bruto_centavos: liquido, valor_liquido_centavos: liquido, valor_total_liquido_centavos: Math.round(liquido / 2),
  valido: true, alertas: [], original: {},
});

