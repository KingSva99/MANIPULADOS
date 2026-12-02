/**
 * Testes do motor de conciliação (Fase 2) — os 17 cenários obrigatórios.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conciliar, resumir } from '../src/lib/manipulados/conciliacao/motor.ts';
import { compararExecucoes } from '../src/lib/manipulados/conciliacao/historico.ts';
import { chaveDoProtocoloLinx } from '../src/lib/manipulados/conciliacao/chaves.ts';
import { classificarProtocolo, normalizarIdentificador } from '../src/lib/manipulados/normalizar.ts';
import {
  CONFIG_PADRAO, type ConfigConciliacao, type EntradaMotor, type FloracellMotor, type LinxMotor, type PedidoMotor, type Resultado,
} from '../src/lib/manipulados/conciliacao/tipos.ts';

const OUT = '2026-10-01', SET = '2026-09-01', NOV = '2026-11-01';
let seq = 0;

function lx(protocolo: string | null, valor: number, filial = '1', comp = OUT): LinxMotor {
  const n = normalizarIdentificador(protocolo);
  seq++;
  return {
    id: `L${seq}`, lote_id: `LL-${comp}`, competencia: comp, linha_origem: seq, protocolo_original: protocolo,
    protocolo_normalizado: n, protocolo_formato: classificarProtocolo(n), nr_ecf: String(800000 + seq),
    cd_filial: filial, valor_centavos: valor, valido: true,
  };
}

function fl(venda: string, liquido: number, filial = '1', comp = OUT, extra: Partial<FloracellMotor> = {}): FloracellMotor {
  seq++;
  return {
    id: `F${seq}`, lote_id: `LF-${comp}`, competencia: comp, linha_origem: seq, venda, filial_convenio: filial,
    cliente: 'Cliente', emissao: comp.slice(0, 8) + '10', previsao_entrega: null, valor_bruto_centavos: liquido + 1000,
    valor_liquido_centavos: liquido, valor_total_liquido_centavos: Math.round(liquido * 0.55),
    pedido_ecommerce: null, valido: true, ...extra,
  };
}

function ped(canal: 'SITE' | 'TELEFONE', protocolo: string | null, venda: string | null, extra: Partial<PedidoMotor> = {}): PedidoMotor {
  seq++;
  return { id: `P${seq}`, canal, protocolo_site: protocolo, numero_venda: venda, filial: null, cliente: null,
    data_pedido: null, valor_centavos: null, competencia: OUT, ...extra };
}

function rodar(p: { linx?: LinxMotor[]; flora?: FloracellMotor[]; pedidos?: PedidoMotor[]; config?: Partial<ConfigConciliacao>;
  periodos?: EntradaMotor['periodos']; comp?: string }): Resultado[] {
  return conciliar({
    competencia: p.comp ?? OUT,
    config: { ...CONFIG_PADRAO, ...p.config },
    linx: p.linx ?? [], floracell: p.flora ?? [], pedidos: p.pedidos ?? [],
    periodos: p.periodos ?? { LINX: [SET, OUT, NOV], FLORACELL: [SET, OUT, NOV] },
  });
}

const porVenda = (rs: Resultado[], v: string) => rs.find((r) => r.venda === v || r.chave === `V:${v}`);

// --------------------------------------------------------------- chaves (regras homologadas)

test('regras de chave homologadas: # ignorado, letra final ignorada, zeros mantidos', () => {
  const k = (s: string) => { const n = normalizarIdentificador(s); return chaveDoProtocoloLinx(n, classificarProtocolo(n), true); };
  assert.deepEqual(k('#60205'), { ok: true, chave: '60205', tipo: 'PROTOCOLO_SITE', regra: '"#" do protocolo do site desconsiderado' });
  assert.equal((k('3357918-F') as { chave: string }).chave, '3357918');
  assert.equal((k('328904C') as { chave: string }).chave, '328904');
  assert.equal((k('3373070-T-DAPHINE') as { chave: string }).chave, '3373070');
  assert.equal((k('0045871') as { chave: string }).chave, '0045871');
  assert.equal((k('REQ 3359654C') as { chave: string }).chave, '3359654');
  assert.equal((k('ORÇAMENTO 3369037') as { chave: string }).chave, '3369037');
  assert.equal((k('ORÇ: 3370450 ADRIANO') as { chave: string }).chave, '3370450');
  assert.equal(k('232 ORÇ 3370547').ok, false);      // dois números: ambíguo
  assert.equal(k('REQ 12345').ok, false);            // número curto
  assert.equal(k('3367247 E 3365369').ok, false);   // dois números: ambíguo
  assert.equal(k('YAGO').ok, false);
  assert.equal(k('0').ok, false);
  assert.equal(k('25').ok, false);
});

// --------------------------------------------------------------- 1, 2

test('1. pedido do site conciliado (protocolo → SaaS → venda → Floracell)', () => {
  const rs = rodar({ pedidos: [ped('SITE', '98521', '458712')], linx: [lx('#98521', 15000)], flora: [fl('458712', 15000)] });
  const r = porVenda(rs, '458712')!;
  assert.equal(r.status, 'CONCILIADO');
  assert.equal(r.origem, 'SITE');
  assert.equal(r.etapa, 'CONCLUIDA');
  assert.equal(rs.length, 1, 'nada sobra: Linx, Floracell e pedido consumidos');
});

test('1b. protocolo do site sem "#" no Linx também concilia pela SaaS', () => {
  const rs = rodar({ pedidos: [ped('SITE', '98521', '458712')], linx: [lx('98521', 15000)], flora: [fl('458712', 15000)] });
  assert.equal(porVenda(rs, '458712')!.status, 'CONCILIADO');
});

test('2. pedido por telefone conciliado (venda = protocolo Linx = VENDA Floracell)', () => {
  const rs = rodar({ pedidos: [ped('TELEFONE', null, '458713')], linx: [lx('458713', 9900)], flora: [fl('458713', 9900)] });
  const r = porVenda(rs, '458713')!;
  assert.equal(r.status, 'CONCILIADO');
  assert.equal(r.origem, 'TELEFONE');
  assert.equal(rs.length, 1);
});

test('2b. Linx × Floracell sem pedido na SaaS: concilia só se "exigir SaaS" estiver desligado', () => {
  const dados = { linx: [lx('3357918-F', 9900)], flora: [fl('3357918', 9900)] };
  assert.equal(porVenda(rodar(dados), '3357918')!.status, 'CONCILIADO');
  assert.equal(porVenda(rodar({ ...dados, config: { exigir_saas: true } }), '3357918')!.status, 'PENDENTE_VINCULO_SAAS');
});

// --------------------------------------------------------------- 3 a 6

test('3. pedido do site sem vínculo (sem número da venda) → PENDENTE DE VÍNCULO SAAS', () => {
  const rs = rodar({ pedidos: [ped('SITE', '98530', null)], linx: [lx('#98530', 1000)] });
  assert.equal(rs.find((r) => r.protocolo === '#98530')!.status, 'PENDENTE_VINCULO_SAAS');
  const so = rodar({ pedidos: [ped('SITE', '98531', null)] });
  assert.equal(so[0].status, 'PENDENTE_VINCULO_SAAS');
  const semSaas = rodar({ linx: [lx('#60205', 1000)] });
  assert.equal(semSaas[0].status, 'PENDENTE_VINCULO_SAAS');
});

test('4. Linx sem Floracell (venda resolvida pela SaaS, ausente na Floracell)', () => {
  const rs = rodar({ pedidos: [ped('TELEFONE', null, '458800')], linx: [lx('458800', 1000)] });
  assert.equal(rs[0].status, 'LINX_SEM_FLORACELL');
});

test('5. Floracell sem Linx, com sugestão (nunca confirmação) por protocolo irregular e por filial+valor', () => {
  const vazio = lx(null, 4321, '3');
  const misto = lx('3367247 E 3365369', 5000, '1');
  const rs = rodar({ linx: [vazio, misto], flora: [fl('3365369', 7000), fl('458900', 4321, '3')] });
  const a = porVenda(rs, '3365369')!;
  assert.equal(a.status, 'FLORACELL_SEM_LINX');
  assert.ok(a.sugestoes.some((s) => s.registro_id === misto.id));
  const b = porVenda(rs, '458900')!;
  assert.equal(b.status, 'FLORACELL_SEM_LINX');
  assert.ok(b.sugestoes.some((s) => s.registro_id === vazio.id));
  // Os lançamentos irregulares viram erro operacional, não conciliação.
  assert.ok(rs.filter((r) => r.erro_operacional).length === 2);
});

test('6. número que não existe na Floracell → VENDA NÃO LOCALIZADA (pendência, nunca conciliado)', () => {
  const rs = rodar({ linx: [lx('9876543', 1000)], flora: [fl('3357918', 1000)] });
  assert.equal(rs.find((r) => r.chave_comparacao === '9876543')!.status, 'LINX_SEM_FLORACELL');
  assert.equal(porVenda(rs, '3357918')!.status, 'FLORACELL_SEM_LINX');
});

// --------------------------------------------------------------- 7, 8

test('7. número de venda duplicado → DUPLICIDADE POTENCIAL (Linx e Floracell)', () => {
  const noLinx = rodar({ linx: [lx('3357918', 1000), lx('3357918-F', 1000, '1')], flora: [fl('3357918', 1000)] });
  assert.equal(porVenda(noLinx, '3357918')!.status, 'DUPLICIDADE_POTENCIAL');
  const naFlora = rodar({ linx: [lx('3357918', 1000)], flora: [fl('3357918', 1000), fl('3357918', 1000)] });
  assert.equal(porVenda(naFlora, '3357918')!.status, 'DUPLICIDADE_POTENCIAL');
  const soFlora = rodar({ flora: [fl('3357919', 1000), fl('3357919', 1000)] });
  assert.equal(soFlora[0].status, 'DUPLICIDADE_POTENCIAL');
});

test('8. venda vinculada a protocolos diferentes → CONFLITO DE VÍNCULO, sem escolher o primeiro', () => {
  const p1 = ped('SITE', '98521', '458712'), p2 = ped('SITE', '98522', '458712');
  const rs = rodar({ pedidos: [p1, p2], linx: [lx('#98521', 15000)], flora: [fl('458712', 15000)] });
  const r = rs.find((x) => x.status === 'CONFLITO_VINCULO')!;
  assert.ok(r);
  assert.deepEqual([...r.pedido_ids].sort(), [p1.id, p2.id].sort(), 'mostra os dois registros');
  assert.ok(!rs.some((x) => x.status === 'CONCILIADO'));
});

test('8b. número ambíguo (protocolo de um pedido e venda de outro) → CONFLITO', () => {
  const rs = rodar({ pedidos: [ped('SITE', '458712', '777777')], linx: [lx('458712', 1000)], flora: [fl('458712', 1000), fl('777777', 1000)] });
  assert.equal(rs.find((r) => r.chave_comparacao === '458712')!.status, 'CONFLITO_VINCULO');
  assert.ok(!rs.some((x) => x.status === 'CONCILIADO'));
});

test('8c. filial diferente entre Linx e Floracell → CONFLITO (Kalug 001 = filial 1)', () => {
  const rs = rodar({ linx: [lx('3357918', 1000, '2')], flora: [fl('3357918', 1000, '1')] });
  assert.equal(porVenda(rs, '3357918')!.status, 'CONFLITO_VINCULO');
});

// --------------------------------------------------------------- 9 a 11

test('9. zeros à esquerda: "0045871" não casa com "45871"', () => {
  const rs = rodar({ linx: [lx('0045871', 1000)], flora: [fl('45871', 1000)] });
  assert.ok(!rs.some((r) => r.status === 'CONCILIADO'));
  const ok = rodar({ linx: [lx('0045871', 1000)], flora: [fl('0045871', 1000)] });
  assert.equal(porVenda(ok, '0045871')!.status, 'CONCILIADO');
});

test('10. valores divergentes → DIVERGÊNCIA DE VALOR (VALOR LIQUIDO); tolerância respeitada; sem homologação vira observação', () => {
  const dados = { linx: [lx('3357918', 12040)], flora: [fl('3357918', 17200)] }; // 30% = desconto de funcionário
  assert.equal(porVenda(rodar(dados), '3357918')!.status, 'CONCILIADO', 'até 30%: conciliado com aviso');
  const sem = { desconto_funcionario_concilia: false };
  const r = porVenda(rodar({ ...dados, config: sem }), '3357918')!;
  assert.equal(r.status, 'DIVERGENCIA_VALOR');
  assert.equal(r.etapa, 'FINANCEIRA');
  assert.equal(r.diferenca_centavos, 12040 - 17200);
  assert.ok(r.campos_divergentes.includes('valor'));
  assert.equal(porVenda(rodar({ ...dados, config: { ...sem, tolerancia_centavos: 6000 } }), '3357918')!.status, 'CONCILIADO');
  const naoHom = porVenda(rodar({ ...dados, config: { ...sem, regra_valor_homologada: false } }), '3357918')!;
  assert.equal(naoHom.status, 'CONCILIADO');
  assert.ok(naoHom.observacoes.some((o) => o.includes('não homologada')));
  // Usa o VALOR LIQUIDO, não o total líquido.
  const tl = porVenda(rodar({ linx: [lx('3357920', 5500)], flora: [fl('3357920', 10000)] }), '3357920')!;
  assert.equal(tl.status, 'DIVERGENCIA_VALOR');
});

test('11. datas divergentes: só classifica com regra de data homologada', () => {
  const pedidos = [ped('TELEFONE', null, '458713', { data_pedido: '2026-10-01' })];
  const dados = { pedidos, linx: [lx('458713', 1000)], flora: [fl('458713', 1000, '1', OUT, { emissao: '2026-10-20' })] };
  const solto = porVenda(rodar(dados), '458713')!;
  assert.equal(solto.status, 'CONCILIADO');
  assert.ok(solto.observacoes.some((o) => o.includes('19 dia(s)')));
  const hom = porVenda(rodar({ ...dados, config: { regra_data_homologada: true, tolerancia_dias: 5 } }), '458713')!;
  assert.equal(hom.status, 'DIVERGENCIA_DATA');
});

// --------------------------------------------------------------- 12, 13

test('12. arquivo/período incompleto → AGUARDANDO ARQUIVO, nunca erro definitivo', () => {
  const periodos = { LINX: [OUT], FLORACELL: [OUT] }; // faltam set e nov
  const rs = rodar({ linx: [lx('3357918', 1000)], flora: [fl('458900', 1000)], periodos });
  assert.ok(rs.every((r) => r.status === 'AGUARDANDO_ARQUIVO'));
  const semFlora = rodar({ linx: [lx('3357918', 1000)], periodos: { LINX: [SET, OUT, NOV], FLORACELL: [] } });
  assert.equal(semFlora[0].status, 'AGUARDANDO_ARQUIVO');
  // Com janela 0 só o próprio mês precisa estar importado.
  const j0 = rodar({ linx: [lx('3357918', 1000)], periodos, config: { janela_meses: 0 } });
  assert.equal(j0[0].status, 'LINX_SEM_FLORACELL');
});

test('13. venda presente em outro período → conciliado com aviso (homologado); sem a regra, divergência de data', () => {
  const rs = rodar({ linx: [lx('3357918', 1000, '1', OUT)], flora: [fl('3357918', 1000, '1', SET)] });
  const r = porVenda(rs, '3357918')!;
  assert.equal(r.status, 'CONCILIADO');
  assert.ok(r.avisos[0].includes('Competência diferente'));
  assert.equal(porVenda(rodar({ linx: [lx('3357918', 1000, '1', OUT)], flora: [fl('3357918', 1000, '1', SET)], config: { competencia_diferente_concilia: false } }), '3357918')!.status, 'DIVERGENCIA_DATA');
  // Processando setembro, a mesma venda aparece pelo lado da Floracell (Linx de outubro).
  const set = rodar({ comp: SET, linx: [lx('3357918', 1000, '1', OUT)], flora: [fl('3357918', 1000, '1', SET)] });
  assert.equal(porVenda(set, '3357918')!.status, 'CONCILIADO');
  assert.ok(!set.some((x) => x.status === 'FLORACELL_SEM_LINX'));
});

// --------------------------------------------------------------- 14, 15

test('14. reprocessamento após correção: pendência vira conciliado e a mudança é registrada', () => {
  const linx = [lx('#98521', 15000)], flora = [fl('458712', 15000)];
  const antes = rodar({ linx, flora, pedidos: [ped('SITE', '98521', null)] });
  const depois = rodar({ linx, flora, pedidos: [ped('SITE', '98521', '458712')] }); // vendedor preencheu
  assert.equal(resumir(antes).CONCILIADO, 0);
  assert.equal(resumir(depois).CONCILIADO, 1);
  const mud = compararExecucoes(antes, depois);
  assert.ok(mud.some((m) => m.status_novo === 'CONCILIADO'));
  assert.ok(mud.every((m) => m.motivo.length > 0));
});

test('15. reprocessamento sem duplicação: mesma entrada → mesmo resultado, chaves únicas, nenhuma mudança', () => {
  const entrada = { linx: [lx('3357918', 1000), lx(null, 50), lx(null, 50)], flora: [fl('3357918', 1000), fl('1', 2)], pedidos: [ped('SITE', '1234', null)] };
  const a = rodar(entrada), b = rodar(entrada);
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map((r) => r.chave)).size, a.length, 'chave única por resultado');
  assert.equal(compararExecucoes(a, b).length, 0);
  // Cada registro de origem aparece em no máximo um resultado.
  const ids = a.flatMap((r) => [...r.linx_ids, ...r.floracell_ids, ...r.pedido_ids]);
  assert.equal(new Set(ids).size, ids.length);
});

// --------------------------------------------------------------- 16, 17

test('16. cancelamento e estorno: valor líquido do Linx; estornado mas cobrado na Floracell → divergência', () => {
  const ok = porVenda(rodar({ linx: [lx('3357918', 2000), lx('3357918', -1000)], flora: [fl('3357918', 1000)] }), '3357918')!;
  assert.equal(ok.status, 'CONCILIADO', 'venda + estorno parcial = líquido igual à Floracell');
  assert.ok(ok.observacoes.some((o) => o.includes('Estorno')));
  const est = porVenda(rodar({ linx: [lx('3357918', 1000), lx('3357918', -1000)], flora: [fl('3357918', 1000)] }), '3357918')!;
  assert.equal(est.status, 'DIVERGENCIA_VALOR');
  assert.ok(est.motivos[0].includes('estornada'));
  const canc = porVenda(rodar({ linx: [lx('3357918', 1000)], flora: [fl('3357918', 0)] }), '3357918')!;
  assert.equal(canc.status, 'DIVERGENCIA_VALOR');
  assert.ok(canc.observacoes.some((o) => o.includes('cancelamento')));
});

test('17. origem incerta (vazio, nome, genérico, texto com dois números) → erro operacional, nunca conciliado', () => {
  const rs = rodar({
    linx: [lx(null, 1000), lx('YAGO', 1000), lx('0', 1000), lx('3367247 E 3365369', 1000)],
    flora: [fl('3367247', 1000), fl('3365369', 1000)],
  });
  const erros = rs.filter((r) => r.erro_operacional).map((r) => r.erro_operacional).sort();
  assert.deepEqual(erros, ['PROTOCOLO_GENERICO', 'PROTOCOLO_IRREGULAR', 'PROTOCOLO_NOME', 'PROTOCOLO_VAZIO']);
  assert.ok(!rs.some((r) => r.status === 'CONCILIADO'));
  assert.ok(rs.filter((r) => r.erro_operacional).every((r) => r.origem === 'NAO_IDENTIFICADA'));
});

test('10b. desconto de funcionário = EXATAMENTE 30%: conciliado com aviso; qualquer outro desconto é erro operacional', () => {
  const v = (linx: number, flora: number, config = {}) => porVenda(rodar({ linx: [lx('3357918', linx)], flora: [fl('3357918', flora)], config }), '3357918')!;
  const func = v(7000, 10000); // exatamente 30%
  assert.equal(func.status, 'CONCILIADO');
  assert.ok(func.avisos[0].startsWith('Desconto de funcionário (30%)'));
  assert.equal(v(12040, 17200).status, 'CONCILIADO', '70% de R$ 172,00 = R$ 120,40');
  assert.equal(v(4060, 5800).status, 'CONCILIADO', '70% de R$ 58,00 = R$ 40,60');
  assert.equal(v(6370, 9100).status, 'CONCILIADO', 'arredondamento de 1 centavo aceito');
  const menor = v(8000, 10000); // 20%: não é funcionário
  assert.equal(menor.status, 'DIVERGENCIA_VALOR');
  assert.ok(menor.motivos[0].includes('Desconto de 20% no Linx') && menor.motivos[0].includes('erro operacional'));
  const maior = v(6900, 10000); // 31%
  assert.equal(maior.status, 'DIVERGENCIA_VALOR');
  assert.ok(maior.motivos[0].includes('erro operacional'));
  assert.equal(v(7100, 10000).status, 'DIVERGENCIA_VALOR', '29% também é erro');
  assert.equal(v(10100, 10000).status, 'DIVERGENCIA_VALOR', 'Linx acima da Floracell nunca é desconto');
  const naoConcilia = v(7000, 10000, { desconto_funcionario_concilia: false });
  assert.equal(naoConcilia.status, 'DIVERGENCIA_VALOR');
  assert.ok(naoConcilia.motivos[0].includes('desconto de funcionário'));
});

test('7b. mesmo número em lojas diferentes: concilia só a loja certa; a outra é VENDA NÃO LOCALIZADA, com sugestão (caso real 3374676)', () => {
  const loja501 = lx('3374676', 6300, '501');
  const loja10 = lx('ORÇ 3374676', 12200, '10');
  const vendaDaLoja10 = fl('3374373', 12200, '10');
  const rs = rodar({ linx: [loja501, loja10], flora: [fl('3374676', 6300, '501'), vendaDaLoja10] });
  const v = porVenda(rs, '3374676')!;
  assert.equal(v.status, 'CONCILIADO', 'venda, loja e valor casam 100% na loja 501');
  assert.deepEqual(v.linx_ids, [loja501.id]);
  const l10 = rs.find((r) => r.linx_ids.includes(loja10.id))!;
  assert.equal(l10.status, 'LINX_SEM_FLORACELL');
  assert.equal(l10.erro_operacional, null, 'sem categoria inventada');
  assert.equal(l10.motivos[0], 'Venda 3374676 (loja 10) não localizada na Floracell.');
  assert.ok(l10.sugestoes.some((s) => s.registro_id === vendaDaLoja10.id), 'sugestão existe, mas fica pendente');
  const sobra = porVenda(rs, '3374373')!;
  assert.equal(sobra.status, 'FLORACELL_SEM_LINX', 'a venda que sobrou continua pendente: sugestão não concilia');
  assert.ok(sobra.sugestoes.some((s) => s.registro_id === loja10.id));
  assert.ok(!rs.some((r) => r.status === 'DUPLICIDADE_POTENCIAL'));
});

test('18. registro inválido no arquivo vira pendência (não some da conciliação)', () => {
  const ruimLinx = { ...lx('3357918', 1000), nr_ecf: null, valido: false };
  const ruimFlora = { ...fl('3357999', 2000), emissao: null, valido: false };
  const rs = rodar({ linx: [ruimLinx], flora: [ruimFlora] });
  const a = rs.find((r) => r.linx_ids.includes(ruimLinx.id))!;
  assert.equal(a.status, 'REGISTRO_INVALIDO');
  assert.ok(a.motivos[0].includes('cupom (Nr_ecf)'));
  const b = rs.find((r) => r.floracell_ids.includes(ruimFlora.id))!;
  assert.equal(b.status, 'REGISTRO_INVALIDO');
  assert.ok(b.motivos[0].includes('emissão'));
  assert.equal(rs.length, 2, 'cada linha inválida aparece uma vez');
});

test('19. total líquido da Floracell fora do padrão vira aviso (sem mudar a conciliação)', () => {
  const ok = porVenda(rodar({ linx: [lx('3357918', 6600)], flora: [fl('3357918', 6600, '1', OUT, { valor_total_liquido_centavos: 10, desconto_aplicado: 0 })] }), '3357918')!;
  assert.equal(ok.status, 'CONCILIADO');
  assert.ok(ok.avisos.some((a) => a.includes('fora do padrão') && a.includes('0,10')));
  const normal = porVenda(rodar({ linx: [lx('3357918', 10000)], flora: [fl('3357918', 10000, '1', OUT, { valor_total_liquido_centavos: 5500, desconto_aplicado: 45 })] }), '3357918')!;
  assert.equal(normal.avisos.length, 0, '45% de desconto: total líquido coerente');
  const orfa = porVenda(rodar({ flora: [fl('3357977', 6600, '1', OUT, { valor_total_liquido_centavos: 10, desconto_aplicado: 0 })] }), '3357977')!;
  assert.ok(orfa.observacoes.some((o) => o.includes('fora do padrão')));
});
