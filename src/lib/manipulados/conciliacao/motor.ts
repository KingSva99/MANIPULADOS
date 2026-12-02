import { chaveDaVenda, chaveDoProtocoloLinx, chaveDoProtocoloSaas, numerosNoTexto } from './chaves.ts';
import type {
  EntradaMotor, FloracellMotor, LinxMotor, Origem, PedidoMotor, Resultado, Status, Sugestao,
} from './tipos.ts';

/**
 * MOTOR DE CONCILIAÇÃO — prioridade absoluta: nenhum falso positivo.
 *
 * Etapa A (identificação): protocolo/venda → existência nas fontes →
 *   unicidade → integridade dos vínculos (filial, SaaS). Qualquer dúvida
 *   PARA aqui com um status de identificação.
 * Etapa B (financeira): só para quem passou na A. Valor (campo e tolerância
 *   configurados), estorno, competência e data.
 *
 * Conciliado só com casamento exato: número da venda, loja, protocolo (quando
 * há pedido do site) e valor (desconto de funcionário até o limite = aviso).
 * Sugestões existem só para investigar: a venda continua pendente.
 */

// ------------------------------------------------------------------ datas

export function somarMeses(competencia: string, n: number): string {
  const [a, m] = competencia.split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

function janela(competencia: string, meses: number): string[] {
  const r: string[] = [];
  for (let i = -meses; i <= meses; i++) r.push(somarMeses(competencia, i));
  return r;
}

const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

const mesAno = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// ------------------------------------------------------------------ motor

interface GrupoLinx {
  chave: string;
  tipo: 'PROTOCOLO_SITE' | 'NUMERO';
  regra: string;
  linhas: LinxMotor[];        // todas as linhas com essa chave, dentro da janela
  ancorado: boolean;          // tem linha na competência processada
}

function base(chave: string): Resultado {
  return {
    chave, status: 'AGUARDANDO_ARQUIVO', etapa: 'IDENTIFICACAO', origem: 'NAO_IDENTIFICADA',
    motivos: [], observacoes: [], erro_operacional: null,
    protocolo: null, chave_comparacao: null, venda: null, filial: null, cliente: null,
    valor_linx_centavos: null, valor_floracell_centavos: null, diferenca_centavos: null,
    competencia_linx: null, competencia_floracell: null,
    linx_ids: [], floracell_ids: [], pedido_ids: [], sugestoes: [], campos_divergentes: [], avisos: [], data_referencia: null,
  };
}

export function conciliar(e: EntradaMotor): Resultado[] {
  const { competencia: M, config: cfg } = e;
  const meses = janela(M, cfg.janela_meses);
  const naJanela = (c: string) => meses.includes(c);

  const faltando = (fonte: 'LINX' | 'FLORACELL') => meses.filter((c) => !e.periodos[fonte].includes(c));
  const faltaLinx = faltando('LINX');
  const faltaFlora = faltando('FLORACELL');

  const linx = e.linx.filter((r) => naJanela(r.competencia));
  const flora = e.floracell.filter((r) => naJanela(r.competencia));

  // --------------------------------------------------------- índices
  const floraPorVenda = new Map<string, FloracellMotor[]>();
  for (const f of flora) {
    const v = chaveDaVenda(f.venda);
    if (!v) continue;
    floraPorVenda.set(v, [...(floraPorVenda.get(v) ?? []), f]);
  }

  const pedidosPorProtocolo = new Map<string, PedidoMotor[]>();
  const pedidosPorVenda = new Map<string, PedidoMotor[]>();
  for (const p of e.pedidos) {
    const k = chaveDoProtocoloSaas(p.protocolo_site);
    if (k) pedidosPorProtocolo.set(k, [...(pedidosPorProtocolo.get(k) ?? []), p]);
    const v = chaveDaVenda(p.numero_venda);
    if (v) pedidosPorVenda.set(v, [...(pedidosPorVenda.get(v) ?? []), p]);
  }

  /** Venda da plataforma ligada a mais de um protocolo diferente → conflito. */
  const conflitoSaasDaVenda = (venda: string): PedidoMotor[] | null => {
    // Qualquer repetição bloqueia: dois protocolos, ou site + telefone, para a mesma venda.
    const ps = pedidosPorVenda.get(venda) ?? [];
    return ps.length > 1 ? ps : null;
  };

  // --------------------------------------------------------- linhas do Linx
  const grupos = new Map<string, GrupoLinx>();
  const irregulares: { r: LinxMotor; erro: NonNullable<Resultado['erro_operacional']>; motivo: string }[] = [];
  const invalidosLinx: LinxMotor[] = [];
  /** Lançamentos cujo número é venda de outra loja na Floracell. */
  const outraLoja: { l: LinxMotor; venda: string }[] = [];

  for (const r of linx) {
    if (!r.valido) { if (r.competencia === M) invalidosLinx.push(r); continue; } // vira REGISTRO_INVALIDO
    const k = chaveDoProtocoloLinx(r.protocolo_normalizado, r.protocolo_formato, cfg.aceitar_sufixo_textual);
    if (!k.ok) {
      if (r.competencia === M) irregulares.push({ r, erro: k.erro, motivo: k.motivo });
      continue;
    }
    // Protocolo do site e número de venda não se misturam no mesmo grupo.
    const id = `${k.tipo}:${k.chave}`;
    const g = grupos.get(id) ?? { chave: k.chave, tipo: k.tipo, regra: k.regra, linhas: [], ancorado: false };
    g.linhas.push(r);
    if (r.competencia === M) g.ancorado = true;
    grupos.set(id, g);
  }

  // --------------------------------------------------------- Etapa A por grupo
  interface Resolucao {
    grupo: GrupoLinx;
    res: Resultado;
    alvo: FloracellMotor[];          // registros da Floracell apontados
    pedidos: PedidoMotor[];
    vendaAlvo: string | null;
    parou: boolean;                  // falhou na identificação
  }
  const resolucoes: Resolucao[] = [];

  // Todos os grupos da janela são resolvidos (um Linx de nov/2026 pode ser o par
  // de uma Floracell de out/2026); só viram resultado os que tocam a competência.
  for (const g of grupos.values()) {
    const res = base(`L:${g.chave}`);
    res.chave_comparacao = g.chave;
    res.protocolo = g.linhas[0].protocolo_original;
    res.filial = g.linhas[0].cd_filial;
    res.linx_ids = g.linhas.map((l) => l.id);
    res.competencia_linx = (g.linhas.find((l) => l.competencia === M) ?? g.linhas[0]).competencia;
    res.observacoes.push(`Chave "${g.chave}" (${g.regra}).`);
    res.valor_linx_centavos = g.linhas.reduce((s, l) => s + (l.valor_centavos ?? 0), 0);

    const r: Resolucao = { grupo: g, res, alvo: [], pedidos: [], vendaAlvo: null, parou: false };
    resolucoes.push(r);
    const parar = (status: Status, motivo: string) => { res.status = status; res.motivos.push(motivo); r.parou = true; };

    // Rotas de identificação.
    const viaSaasSite = (pedidosPorProtocolo.get(g.chave) ?? []);
    const viaSaasTel = g.tipo === 'NUMERO'
      ? (pedidosPorVenda.get(g.chave) ?? []).filter((p) => p.canal === 'TELEFONE') : [];
    const viaDireta = g.tipo === 'NUMERO' ? (floraPorVenda.get(g.chave) ?? []) : [];

    if (viaSaasSite.length > 1) { parar('CONFLITO_VINCULO', `Protocolo ${g.chave} aparece em ${viaSaasSite.length} pedidos da plataforma.`); r.pedidos = viaSaasSite; continue; }

    const vendasCandidatas = new Set<string>();
    const site = viaSaasSite[0];
    if (site) {
      r.pedidos.push(site);
      res.origem = 'SITE';
      const v = chaveDaVenda(site.numero_venda);
      if (!v) {
        parar('PENDENTE_VINCULO_SAAS', `Pedido do site ${site.protocolo_site} ainda sem número da venda na plataforma.`);
        continue;
      }
      vendasCandidatas.add(v);
    }
    if (viaSaasTel.length > 0) {
      r.pedidos.push(...viaSaasTel);
      res.origem = res.origem === 'SITE' ? 'NAO_IDENTIFICADA' : 'TELEFONE';
      vendasCandidatas.add(g.chave);
    }
    if (viaDireta.length > 0) vendasCandidatas.add(g.chave);

    // O mesmo número leva a vendas diferentes (protocolo de um, venda de outro): ambíguo.
    if (vendasCandidatas.size > 1) {
      parar('CONFLITO_VINCULO',
        `O número ${g.chave} é protocolo de um pedido do site (venda ${[...vendasCandidatas].filter((v) => v !== g.chave).join(', ')}) e também número de venda da Floracell. Análise humana necessária.`);
      continue;
    }

    if (vendasCandidatas.size === 0) {
      if (g.tipo === 'PROTOCOLO_SITE') {
        parar('PENDENTE_VINCULO_SAAS', `Protocolo do site ${g.chave} não cadastrado na plataforma: sem ele não há como chegar à venda da Floracell.`);
        for (const f of flora) {
          if (chaveDaVenda(f.pedido_ecommerce) === g.chave) {
            res.sugestoes.push({ fonte: 'FLORACELL', registro_id: f.id, motivo: `NRPEDIDOECOMMERCE ${f.pedido_ecommerce} igual ao protocolo.` });
          }
        }
      } else if (faltaFlora.length) {
        parar('AGUARDANDO_ARQUIVO', `Venda ${g.chave} não encontrada; falta a Floracell de ${faltaFlora.map(mesAno).join(', ')}.`);
      } else {
        parar('LINX_SEM_FLORACELL', `Venda ${g.chave} (loja ${res.filial ?? '—'}) não localizada na Floracell (${meses.map(mesAno).join(', ')}).`);
      }
      continue;
    }

    const venda = [...vendasCandidatas][0];
    r.vendaAlvo = venda;
    res.venda = venda;
    res.chave = `V:${venda}`;

    // Pedido da plataforma que também conhece essa venda (origem).
    for (const p of pedidosPorVenda.get(venda) ?? []) if (!r.pedidos.includes(p)) r.pedidos.push(p);
    if (res.origem === 'NAO_IDENTIFICADA' && r.pedidos.length === 1) res.origem = r.pedidos[0].canal;

    const conflito = conflitoSaasDaVenda(venda);
    if (conflito) {
      r.pedidos = conflito;
      parar('CONFLITO_VINCULO', `A venda ${venda} está ligada a ${conflito.length} pedidos da plataforma (${conflito.map((p) => p.protocolo_site ?? `telefone`).join(' e ')}).`);
      continue;
    }

    r.alvo = floraPorVenda.get(venda) ?? [];
    if (r.alvo.length === 0) {
      if (faltaFlora.length) parar('AGUARDANDO_ARQUIVO', `Venda ${venda} ainda não aparece; falta a Floracell de ${faltaFlora.map(mesAno).join(', ')}.`);
      else parar('LINX_SEM_FLORACELL', `Venda ${venda} está no Linx mas não na Floracell (${meses.map(mesAno).join(', ')}).`);
      continue;
    }

    // Mesmo número em lojas diferentes NÃO é duplicidade: a venda da Floracell
    // pertence a uma loja só. Fica o lançamento dessa loja; o da outra loja é
    // coincidência ou digitação errada e vira pendência própria (com sugestão).
    // Ex. real (out/2026): 3374676 é venda da loja 501 (R$ 63); "ORÇ 3374676"
    // na loja 10 (R$ 122) era outra venda.
    const lojaFlora = r.alvo.length === 1 ? r.alvo[0].filial_convenio : null;
    if (lojaFlora) {
      const outras = g.linhas.filter((l) => l.cd_filial && l.cd_filial !== lojaFlora);
      if (outras.length > 0 && outras.length < g.linhas.length) {
        g.linhas = g.linhas.filter((l) => !outras.includes(l));
        res.linx_ids = g.linhas.map((l) => l.id);
        res.protocolo = g.linhas[0].protocolo_original;
        res.filial = g.linhas[0].cd_filial;
        res.valor_linx_centavos = g.linhas.reduce((s, l) => s + (l.valor_centavos ?? 0), 0);
        res.competencia_linx = (g.linhas.find((l) => l.competencia === M) ?? g.linhas[0]).competencia;
        g.ancorado = g.linhas.some((l) => l.competencia === M);
        for (const l of outras) outraLoja.push({ l, venda });
      }
    }
  }

  // Uma venda da Floracell apontada por mais de um grupo do Linx = duplicidade.
  const usoFlora = new Map<string, Resolucao[]>();
  for (const r of resolucoes) for (const f of r.alvo) usoFlora.set(f.id, [...(usoFlora.get(f.id) ?? []), r]);

  const resultados: Resultado[] = [];
  const consumidosFlora = new Set<string>();
  const consumidosPedidos = new Set<string>();
  const jaFundidos = new Set<Resolucao>();

  for (const r of resolucoes) {
    if (jaFundidos.has(r)) continue;
    if (!r.grupo.ancorado && !r.alvo.some((f) => f.competencia === M)) continue;
    const { res, grupo: g } = r;
    for (const f of r.alvo) consumidosFlora.add(f.id);
    for (const p of r.pedidos) consumidosPedidos.add(p.id);
    res.pedido_ids = r.pedidos.map((p) => p.id);
    res.cliente = r.alvo[0]?.cliente ?? r.pedidos.find((p) => p.cliente)?.cliente ?? null;

    if (r.parou) { resultados.push(res); continue; }

    const parar = (status: Status, motivo: string) => { res.status = status; res.motivos.push(motivo); r.parou = true; };

    // Outros grupos do Linx que apontam para a mesma venda: junta e bloqueia.
    const concorrentes = new Set<Resolucao>();
    for (const f of r.alvo) for (const o of usoFlora.get(f.id) ?? []) if (o !== r) concorrentes.add(o);
    if (concorrentes.size > 0) {
      for (const o of concorrentes) {
        jaFundidos.add(o);
        res.linx_ids.push(...o.res.linx_ids);
        for (const p of o.pedidos) if (!res.pedido_ids.includes(p.id)) res.pedido_ids.push(p.id);
      }
      parar('DUPLICIDADE_POTENCIAL', `A venda ${r.vendaAlvo} aparece no Linx com protocolos diferentes (${[r, ...concorrentes].map((x) => x.res.protocolo).join(', ')}).`);
    }

    // Unicidade.
    res.floracell_ids = r.alvo.map((f) => f.id);
    const positivos = g.linhas.filter((l) => (l.valor_centavos ?? 0) > 0);
    const estornos = g.linhas.filter((l) => (l.valor_centavos ?? 0) < 0);
    if (!r.parou && r.alvo.length > 1) parar('DUPLICIDADE_POTENCIAL', `A venda ${r.vendaAlvo} aparece ${r.alvo.length} vezes na Floracell.`);
    if (!r.parou && positivos.length > 1) {
      parar('DUPLICIDADE_POTENCIAL', `O protocolo aparece em ${positivos.length} lançamentos do Linx (${positivos.map((l) => `filial ${l.cd_filial} cupom ${l.nr_ecf}`).join('; ')}).`);
    }

    const f = r.alvo[0];
    res.competencia_floracell = f.competencia;
    res.data_referencia = f.emissao ?? r.pedidos.find((p) => p.data_pedido)?.data_pedido ?? null;

    // Integridade: filial (Kalug 001 = filial 1, homologado).
    if (!r.parou) {
      const filiaisLinx = new Set(g.linhas.map((l) => l.cd_filial));
      if (f.filial_convenio && [...filiaisLinx].some((x) => x !== f.filial_convenio)) {
        res.campos_divergentes.push('filial');
        parar('CONFLITO_VINCULO', `Filial diferente: Linx ${[...filiaisLinx].join(', ')} × Floracell ${f.filial_convenio}.`);
      }
      const filialSaas = r.pedidos.find((p) => p.filial)?.filial;
      if (!r.parou && filialSaas && f.filial_convenio && String(Number(filialSaas)) !== f.filial_convenio) {
        res.campos_divergentes.push('filial');
        parar('CONFLITO_VINCULO', `Filial da plataforma (${filialSaas}) diferente da Floracell (${f.filial_convenio}).`);
      }
    }
    if (!r.parou && cfg.exigir_saas && r.pedidos.length === 0) {
      parar('PENDENTE_VINCULO_SAAS', `Venda ${r.vendaAlvo} conferida entre Linx e Floracell, mas sem pedido na plataforma (regra "exigir SaaS" ligada).`);
    }

    // Valores sempre preenchidos para a tela, mesmo quando parou.
    const linxLiquido = g.linhas.reduce((s, l) => s + (l.valor_centavos ?? 0), 0);
    const valorFlora = valorDaFloracell(f, cfg.campo_valor_floracell);
    res.valor_linx_centavos = linxLiquido;
    res.valor_floracell_centavos = valorFlora;
    res.diferenca_centavos = valorFlora === null ? null : linxLiquido - valorFlora;

    if (r.parou) { resultados.push(res); continue; }

    // ------------------------------------------------------- Etapa B
    res.etapa = 'FINANCEIRA';
    const financeiros: { status: Status; motivo: string }[] = [];

    if (estornos.length) {
      res.observacoes.push(`Estorno/devolução no Linx: ${estornos.length} lançamento(s) negativo(s); comparado o valor líquido ${brl(linxLiquido)}.`);
    }
    if (valorFlora !== null && valorFlora <= 0) res.observacoes.push('Valor zero ou negativo na Floracell (possível cancelamento).');

    if (valorFlora === null) {
      financeiros.push({ status: 'DIVERGENCIA_VALOR', motivo: 'Valor da Floracell ausente.' });
    } else if (Math.abs(linxLiquido - valorFlora) > cfg.tolerancia_centavos) {
      res.campos_divergentes.push('valor');
      const txt = `Valor Linx ${brl(linxLiquido)} × Floracell ${rotuloCampo(cfg.campo_valor_floracell)} ${brl(valorFlora)} (diferença ${brl(linxLiquido - valorFlora)}).`;
      // Desconto de funcionário é EXATAMENTE o percentual homologado (30%): o Linx
      // registra 70% do líquido, com 1 centavo de folga só pelo arredondamento.
      // Qualquer outro desconto (maior ou menor) é erro operacional.
      const pctFunc = cfg.desconto_funcionario_pct;
      const esperadoFunc = Math.round(valorFlora * (1 - pctFunc / 100));
      const descontoFuncionario = linxLiquido > 0 && Math.abs(linxLiquido - esperadoFunc) <= 1;
      const descontoPct = valorFlora > 0 ? ((valorFlora - linxLiquido) / valorFlora) * 100 : 0;
      const pct = descontoPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
      if (linxLiquido === 0 && estornos.length) financeiros.push({ status: 'DIVERGENCIA_VALOR', motivo: `Venda estornada no Linx, mas cobrada pela Floracell. ${txt}` });
      else if (descontoFuncionario && cfg.desconto_funcionario_concilia) {
        res.avisos.push(`Desconto de funcionário (${pctFunc}%): Linx ${brl(linxLiquido)} = ${100 - pctFunc}% do líquido ${brl(valorFlora)}.`);
      } else if (descontoFuncionario && cfg.regra_valor_homologada) {
        financeiros.push({ status: 'DIVERGENCIA_VALOR', motivo: `${txt} Desconto de exatamente ${pctFunc}% (desconto de funcionário).` });
      } else if (cfg.regra_valor_homologada) {
        financeiros.push({ status: 'DIVERGENCIA_VALOR', motivo: linxLiquido < valorFlora && linxLiquido > 0
          ? `${txt} Desconto de ${pct}% no Linx: só o desconto de funcionário (exatamente ${pctFunc}%) é aceito — erro operacional.` : txt });
      }
      else res.observacoes.push(`${txt} Regra de valor não homologada: não classificado como divergência.`);
    }

    const compLinx = g.linhas.find((l) => l.competencia === M)?.competencia ?? g.linhas[0].competencia;
    if (f.competencia !== compLinx) {
      res.campos_divergentes.push('competencia');
      const txt = `Competência diferente: Linx ${mesAno(compLinx)} × Floracell ${mesAno(f.competencia)}.`;
      if (cfg.competencia_diferente_concilia) res.avisos.push(`${txt} Venda lançada em mês diferente.`);
      else financeiros.push({ status: 'DIVERGENCIA_DATA', motivo: txt });
    }

    const pedidoComData = r.pedidos.find((p) => p.data_pedido);
    const dataFlora = cfg.campo_data_floracell === 'emissao' ? f.emissao : f.previsao_entrega;
    if (pedidoComData?.data_pedido && dataFlora) {
      const d = diasEntre(pedidoComData.data_pedido, dataFlora);
      if (Math.abs(d) > cfg.tolerancia_dias) {
        res.campos_divergentes.push('data');
        const txt = `Data do pedido ${pedidoComData.data_pedido} × Floracell (${cfg.campo_data_floracell}) ${dataFlora}: ${d} dia(s).`;
        if (cfg.regra_data_homologada) financeiros.push({ status: 'DIVERGENCIA_DATA', motivo: txt });
        else res.observacoes.push(`${txt} Regra de data não homologada: só informativo.`);
      }
    }

    const anomalia = anomaliaTotalLiquido(f);
    if (anomalia) res.avisos.push(anomalia);

    if (financeiros.length) {
      res.status = financeiros[0].status; // valor tem precedência sobre data
      res.motivos.push(...financeiros.map((x) => x.motivo));
    } else {
      res.status = 'CONCILIADO';
      res.etapa = 'CONCLUIDA';
      if (res.avisos.length) res.motivos.push('Conciliado com aviso.');
      res.motivos.push(r.pedidos.length
        ? `Mesma venda nas três fontes (${res.origem === 'SITE' ? 'site' : res.origem === 'TELEFONE' ? 'telefone' : 'origem a confirmar'}).`
        : 'Mesma venda no Linx e na Floracell; filial e valor conferem. Sem pedido na plataforma.');
    }
    resultados.push(res);
  }

  // --------------------------------------------------------- Linx irregular (erro operacional)
  const usadasChave = new Map<string, number>();
  for (const { r, erro, motivo } of irregulares) {
    const k0 = `LX:${r.cd_filial}:${r.nr_ecf}`;
    const n = (usadasChave.get(k0) ?? 0) + 1;
    usadasChave.set(k0, n);
    const res = base(n === 1 ? k0 : `${k0}:${n}`);
    res.status = 'PROTOCOLO_NAO_LOCALIZADO';
    res.erro_operacional = erro;
    res.protocolo = r.protocolo_original;
    res.filial = r.cd_filial;
    res.valor_linx_centavos = r.valor_centavos;
    res.competencia_linx = r.competencia;
    res.linx_ids = [r.id];
    res.motivos.push(`Erro operacional no Linx: ${motivo}`);
    resultados.push(res);
  }

  // --------------------------------------------------------- registro inválido (Linx e Floracell)
  // Linha com dado obrigatório ausente/ilegível não pode sumir da conciliação.
  for (const r of invalidosLinx) {
    const res = base(`INV:L:${r.cd_filial ?? '—'}:${r.nr_ecf ?? `linha${r.linha_origem}`}`);
    res.status = 'REGISTRO_INVALIDO';
    res.protocolo = r.protocolo_original;
    res.filial = r.cd_filial;
    res.valor_linx_centavos = r.valor_centavos;
    res.competencia_linx = r.competencia;
    res.linx_ids = [r.id];
    const falta = [!r.nr_ecf && 'cupom (Nr_ecf)', !r.cd_filial && 'loja (Cd_filial)', r.valor_centavos === null && 'valor (Vlr_it)'].filter(Boolean);
    res.motivos.push(`Linha ${r.linha_origem} do arquivo Linx com dado inválido: ${falta.length ? falta.join(', ') : 'quantidade ou valor ilegível'}. Não entra na conciliação até ser corrigida.`);
    resultados.push(res);
  }
  for (const f of e.floracell.filter((x) => x.competencia === M && !x.valido)) {
    const res = base(`INV:F:${f.filial_convenio ?? '—'}:${f.venda ?? `linha${f.linha_origem}`}`);
    res.status = 'REGISTRO_INVALIDO';
    res.venda = f.venda;
    res.filial = f.filial_convenio;
    res.cliente = f.cliente;
    res.valor_floracell_centavos = valorDaFloracell(f, cfg.campo_valor_floracell);
    res.competencia_floracell = f.competencia;
    res.floracell_ids = [f.id];
    const falta = [!f.venda && 'número da venda', !f.emissao && 'emissão', f.valor_liquido_centavos === null && 'valor líquido',
      f.valor_bruto_centavos === null && 'valor bruto', f.valor_total_liquido_centavos === null && 'total líquido'].filter(Boolean);
    res.motivos.push(`Linha ${f.linha_origem} do relatório Floracell com dado inválido: ${falta.length ? falta.join(', ') : 'dado ilegível'}. Não entra na conciliação até ser corrigida.`);
    resultados.push(res);
  }

  // --------------------------------------------------------- Floracell sem Linx
  const linxSemChave = linx.filter((r) => r.valido && !chaveDoProtocoloLinx(r.protocolo_normalizado, r.protocolo_formato, cfg.aceitar_sufixo_textual).ok);
  const floraAncorada = e.floracell.filter((f) => f.competencia === M && f.valido);
  const orfasFlora: FloracellMotor[] = [];
  const floraPorVendaAncorada = new Map<string, FloracellMotor[]>();
  for (const f of floraAncorada) {
    if (consumidosFlora.has(f.id)) continue;
    const v = chaveDaVenda(f.venda) ?? `#${f.id}`;
    floraPorVendaAncorada.set(v, [...(floraPorVendaAncorada.get(v) ?? []), f]);
  }

  for (const [venda, fs] of floraPorVendaAncorada) {
    const f = fs[0];
    const res = base(`V:${venda}`);
    res.etapa = 'IDENTIFICACAO';
    res.venda = f.venda;
    res.filial = f.filial_convenio;
    res.cliente = f.cliente;
    res.floracell_ids = fs.map((x) => x.id);
    res.competencia_floracell = f.competencia;
    res.data_referencia = f.emissao;
    res.valor_floracell_centavos = valorDaFloracell(f, cfg.campo_valor_floracell);

    const ps = pedidosPorVenda.get(venda) ?? [];
    res.pedido_ids = ps.map((p) => p.id);
    for (const p of ps) consumidosPedidos.add(p.id);
    if (ps.length === 1) res.origem = ps[0].canal;

    const conflito = conflitoSaasDaVenda(venda);
    if (conflito) {
      res.status = 'CONFLITO_VINCULO';
      res.motivos.push(`A venda ${venda} está ligada a ${conflito.length} pedidos da plataforma.`);
    } else if (fs.length > 1) {
      res.status = 'DUPLICIDADE_POTENCIAL';
      res.motivos.push(`A venda ${venda} aparece ${fs.length} vezes na Floracell.`);
    } else if (faltaLinx.length) {
      res.status = 'AGUARDANDO_ARQUIVO';
      res.motivos.push(`Venda não localizada no Linx; falta o Linx de ${faltaLinx.map(mesAno).join(', ')}.`);
    } else {
      res.status = 'FLORACELL_SEM_LINX';
      res.motivos.push(`Venda ${venda} (loja ${f.filial_convenio ?? '—'}) não localizada no Linx (${meses.map(mesAno).join(', ')}).`);
    }
    const anomalia = anomaliaTotalLiquido(f);
    if (anomalia) res.observacoes.push(anomalia);
    // Sugestão é ajuda para investigar: a venda continua PENDENTE.
    res.sugestoes = sugerirLinx(f, res.valor_floracell_centavos, [...linxSemChave, ...outraLoja.map((x) => x.l)]);
    resultados.push(res);
    if (res.status === 'FLORACELL_SEM_LINX') orfasFlora.push(f);
  }

  // --------------------------------------------------------- venda não localizada na loja do lançamento
  // O número existe na Floracell, mas não para esta loja: para esta loja a venda não existe.
  for (const { l, venda } of outraLoja) {
    if (l.competencia !== M) continue;
    const res = base(`LX:${l.cd_filial}:${l.nr_ecf}`);
    res.status = 'LINX_SEM_FLORACELL';
    res.protocolo = l.protocolo_original;
    res.chave_comparacao = venda;
    res.filial = l.cd_filial;
    res.valor_linx_centavos = l.valor_centavos;
    res.competencia_linx = l.competencia;
    res.linx_ids = [l.id];
    res.motivos.push(`Venda ${venda} (loja ${l.cd_filial}) não localizada na Floracell.`);
    for (const fo of orfasFlora) {
      if (fo.filial_convenio === l.cd_filial && valorDaFloracell(fo, cfg.campo_valor_floracell) === l.valor_centavos) {
        res.sugestoes.push({ fonte: 'FLORACELL', registro_id: fo.id, motivo: `Venda ${fo.venda} da loja ${fo.filial_convenio}, mesmo valor (${brl(l.valor_centavos ?? 0)}), sem lançamento no Linx.` });
      }
    }
    res.sugestoes = res.sugestoes.slice(0, 5);
    resultados.push(res);
  }

  // --------------------------------------------------------- pedidos da plataforma sem par
  for (const p of e.pedidos) {
    if (p.competencia !== M || consumidosPedidos.has(p.id)) continue;
    const res = base(`P:${p.id}`);
    res.origem = p.canal;
    res.protocolo = p.protocolo_site;
    res.venda = p.numero_venda;
    res.filial = p.filial;
    res.cliente = p.cliente;
    res.pedido_ids = [p.id];
    const v = chaveDaVenda(p.numero_venda);
    const conflito = v ? conflitoSaasDaVenda(v) : null;
    if (conflito) {
      res.chave = `V:${v}`;
      res.pedido_ids = conflito.map((x) => x.id);
      for (const x of conflito) consumidosPedidos.add(x.id);
      res.status = 'CONFLITO_VINCULO';
      res.motivos.push(`A venda ${v} está ligada a ${conflito.length} pedidos da plataforma (${conflito.map((x) => x.protocolo_site ?? 'telefone').join(' e ')}).`);
    } else if (p.canal === 'SITE' && !v) {
      res.status = 'PENDENTE_VINCULO_SAAS';
      res.motivos.push(`Pedido do site ${p.protocolo_site} sem número da venda (vendedor ainda não preencheu).`);
    } else if (faltaLinx.length) {
      res.status = 'AGUARDANDO_ARQUIVO';
      res.motivos.push(`Pedido da plataforma ainda não encontrado; falta o Linx de ${faltaLinx.map(mesAno).join(', ')}.`);
    } else {
      res.status = 'PROTOCOLO_NAO_LOCALIZADO';
      res.motivos.push(`Pedido da plataforma (${p.canal === 'SITE' ? `protocolo ${p.protocolo_site}` : `venda ${p.numero_venda}`}) não encontrado no Linx.`);
    }
    resultados.push(res);
  }

  // Chave única por execução (defesa: nunca dois resultados para a mesma venda).
  const vistos = new Map<string, number>();
  for (const r of resultados) {
    const n = (vistos.get(r.chave) ?? 0) + 1;
    vistos.set(r.chave, n);
    if (n > 1) r.chave = `${r.chave}#${n}`;
  }
  return resultados;
}

/**
 * Total líquido da Floracell incoerente com líquido × (1 − desconto aplicado):
 * em out/2026, 7 vendas tinham total líquido de R$ 0,10. Não muda a
 * conciliação (que usa o VALOR LIQUIDO), mas precisa ficar visível.
 */
export function anomaliaTotalLiquido(f: FloracellMotor): string | null {
  const liq = f.valor_liquido_centavos, tot = f.valor_total_liquido_centavos, desc = f.desconto_aplicado;
  if (liq === null || tot === null || desc === null || desc === undefined) return null;
  const esperado = Math.round(liq * (1 - desc / 100));
  if (Math.abs(esperado - tot) <= 10) return null;
  return `Floracell: total líquido ${brl(tot)} fora do padrão (líquido ${brl(liq)} com ${desc}% de desconto daria ${brl(esperado)}). Confirmar com a Floracell (bonificação ou cancelamento?).`;
}

function valorDaFloracell(f: FloracellMotor, campo: string): number | null {
  if (campo === 'valor_bruto') return f.valor_bruto_centavos;
  if (campo === 'valor_total_liquido') return f.valor_total_liquido_centavos;
  return f.valor_liquido_centavos;
}

function rotuloCampo(c: string) {
  return c === 'valor_bruto' ? 'VALOR BRUTO' : c === 'valor_total_liquido' ? 'VALOR TOTAL LIQUIDO' : 'VALOR LIQUIDO';
}

/**
 * Candidatos para investigar uma venda da Floracell sem Linx. Só SUGESTÃO —
 * nunca concilia; a venda continua pendente até o lançamento ser corrigido.
 */
function sugerirLinx(f: FloracellMotor, valor: number | null, candidatos: LinxMotor[]): Sugestao[] {
  const out: Sugestao[] = [];
  const venda = chaveDaVenda(f.venda);
  for (const l of candidatos) {
    if (venda && numerosNoTexto(l.protocolo_normalizado).includes(venda)) {
      out.push({ fonte: 'LINX', registro_id: l.id, motivo: `O protocolo "${l.protocolo_original}" contém o número ${venda}.` });
    }
  }
  if (valor !== null) {
    const mesmos = candidatos.filter((l) => l.cd_filial === f.filial_convenio && l.valor_centavos === valor && !out.some((o) => o.registro_id === l.id));
    if (mesmos.length > 0 && mesmos.length <= 3) {
      for (const l of mesmos) out.push({ fonte: 'LINX', registro_id: l.id, motivo: `Mesma loja (${l.cd_filial}) e mesmo valor (${brl(valor)}); protocolo "${l.protocolo_original ?? 'vazio'}".` });
    }
  }
  return out.slice(0, 5);
}

export function resumir(resultados: Resultado[]): Record<Status, number> {
  const c = Object.fromEntries(
    ['CONCILIADO', 'PENDENTE_VINCULO_SAAS', 'LINX_SEM_FLORACELL', 'FLORACELL_SEM_LINX', 'PROTOCOLO_NAO_LOCALIZADO',
      'DIVERGENCIA_VALOR', 'DIVERGENCIA_DATA', 'DUPLICIDADE_POTENCIAL', 'CONFLITO_VINCULO', 'AGUARDANDO_ARQUIVO', 'REGISTRO_INVALIDO'].map((s) => [s, 0]),
  ) as Record<Status, number>;
  for (const r of resultados) c[r.status]++;
  return c;
}

export type { Origem };
