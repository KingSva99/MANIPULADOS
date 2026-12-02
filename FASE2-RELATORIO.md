# Fase 2 — Motor de triangulação e conciliação · Relatório de entrega

Data: 25/11/2026 · Dados: Linx e Floracell de out/2026 (já importados na Fase 1) · SaaS: sem pedidos cadastrados ainda.

**Princípio:** nenhum falso positivo. Na dúvida, a venda fica pendente. Nome, data e valor nunca confirmam identidade; servem apenas para **sugerir** candidatos.

## 1. Arquitetura do motor

```
Fase 1 (normalizado no banco)          Fase 2
 mani_linx_registros ─┐
 mani_floracell_reg. ─┼─> carregarEntrada() ─> conciliar()  ─> mani_registrar_conciliacao()
 mani_pedidos (SaaS) ─┘   (lotes vigentes da    função pura,     transação única:
 mani_config ─────────────  janela + pedidos     sem banco        execução + resultados
                            + regras + hash)     (testável)       + mudanças vs anterior
```

| Peça | Arquivo | Papel |
|---|---|---|
| Chaves de comparação | `src/lib/manipulados/conciliacao/chaves.ts` | Regras homologadas do protocolo |
| Motor | `src/lib/manipulados/conciliacao/motor.ts` | Etapa A (identificação) e Etapa B (financeira), uma função pura |
| Histórico | `conciliacao/historico.ts` + função SQL | O que mudou entre execuções, por chave estável |
| Dados | `conciliacao/api.ts` | Carrega a entrada (paginada), calcula a impressão, grava, consulta |
| Banco | `supabase/migrations/0002_manipulados_fase2.sql` | `mani_config` (+ histórico), `mani_conciliacao_execucoes`, `_resultados`, `_mudancas`, `mani_registrar_conciliacao()` |
| Telas | `Conciliacao.tsx`, `Pendencias.tsx`, `Regras.tsx`, `DetalheResultado.tsx` | Resultados, erros operacionais, regras, três fontes lado a lado |

**Reprocessamento e histórico:**
- Cada processamento é uma **execução** por empresa e competência. A nova vira a vigente e as anteriores ficam guardadas com todos os resultados.
- A **impressão** é um hash da entrada: lotes vigentes, pedidos com a data da última alteração, regras e versão do motor. Se for igual à da execução vigente, nada é gravado. Por isso reprocessar não duplica resultados.
- Cada venda tem uma **chave estável**, por exemplo `V:3357918` ou `L:60205`. É ela que registra a mudança de situação, como `FLORACELL_SEM_LINX` → `CONCILIADO`, e o motivo.
- O reprocessamento roda **sozinho** após cada importação confirmada (no mês e nos meses vizinhos com arquivo) e após cada pedido da SaaS cadastrado ou alterado. Também dá para reprocessar pelo botão Reprocessar.
- A competência dos pedidos sem data vem da data de criação.

## 2. Regras implementadas

**Etapa A — Identificação** (a primeira falha encerra a análise da venda):

1. Chave do protocolo do Linx (homologado em 25/11):
   - `#60205` → `60205`: protocolo do site, o `#` é desconsiderado.
   - Número puro → número da VENDA da Floracell.
   - `3357918-F` / `328904C` → `3357918` / `328904`: a letra final é irrelevante.
   - `3373070-T-DAPHINE` → `3373070`: extensão configurável, **a confirmar** (ver item 5).
   - Vazio, nome, genérico (`0`, `1`, `11111`, números com menos de 4 dígitos) ou texto com dois números → **erro operacional**.
   - Zeros à esquerda nunca são removidos.
2. Rotas:
   - **Site:** protocolo → pedido da SaaS → número da venda → Floracell.
   - **Telefone:** venda da SaaS = protocolo do Linx = VENDA da Floracell.
   - **Direta:** protocolo do Linx = VENDA da Floracell. Concilia sem SaaS enquanto a regra "Exigir pedido na SaaS" estiver desligada.
3. Bloqueios, todos com análise humana:
   - O mesmo número levando a vendas diferentes (protocolo de um pedido e venda de outro) → CONFLITO.
   - Venda ligada a mais de um pedido da SaaS → CONFLITO (os registros são exibidos, nenhum é escolhido).
   - Filial diferente entre Linx e Floracell (`Kalug 001` = filial 1) → CONFLITO.
   - Mesma venda em mais de um lançamento do Linx (inclusive em meses diferentes) ou repetida na Floracell → DUPLICIDADE POTENCIAL.
4. Fonte ou período faltando → **AGUARDANDO ARQUIVO/PERÍODO**, nunca erro definitivo. A janela padrão procura 1 mês antes e 1 depois.

**Etapa B — Validação financeira** (só para vendas identificadas):

- **Valor:** VALOR LIQUIDO da Floracell × Vlr_it do Linx (homologado). Tolerância configurável, padrão R$ 0,00, arredondamento no centavo. Com a regra desligada, a diferença aparece só como observação.
- **Estorno/devolução:** lançamentos negativos no Linx são somados ao valor da venda. Venda estornada no Linx mas cobrada pela Floracell → divergência de valor. Valor zero na Floracell → observação de possível cancelamento.
- **Competência:** Linx e Floracell em meses diferentes → DIVERGÊNCIA DE DATA.
- **Data:** data do pedido na SaaS × EMISSAO da Floracell (configurável). **Não homologada**: hoje é só informativa. O Linx não tem data.

## 3. Exemplos reais (outubro/2026)

| Linx (protocolo) | Floracell | Resultado | Por quê |
|---|---|---|---|
| `3357918-F`, filial 1, R$ 103,00 | venda 3357918, Kalug 001, líquido R$ 103,00 | **Conciliado** | Letra ignorada; filial e valor conferem |
| `3373070-T-DAPHINE`, R$ 170,00 | venda 3373070, R$ 170,00 | **Conciliado** | Letra e nome ignorados (regra a confirmar) |
| `329282`, R$ 40,60 | venda 329282, líquido R$ 58,00 | **Divergência de valor** (−R$ 17,40) | Linx = 70% do líquido |
| `328229`, R$ 187,00 | venda 328229, líquido R$ 81,00 | **Divergência de valor** (+R$ 106,00) | Linx acima da Floracell |
| `#60205`, R$ 136,00 | — | **Pendente de vínculo SaaS** | Protocolo do site sem pedido na SaaS |
| `10101`, filial 4 | — | **Protocolo não localizado** | Não é venda nem pedido em lugar nenhum |
| (lançamento com `REQ 3359654C`) | venda 3359654, R$ 56,00 | **Floracell sem Linx** + sugestão | Protocolo irregular contém o número; sugerido, nunca conciliado |

**Totais de out/2026 no Supabase real**, com o padrão de 1 mês antes e depois; setembro e novembro ainda não foram importados:

| Status | Qtde |
|---|---|
| Conciliado | 461 |
| Divergência de valor | 39 |
| Pendente de vínculo SaaS | 9 (protocolos `#`) |
| Protocolo não localizado | 788 erros operacionais |
| Aguardando arquivo/período | 911 (839 vendas da Floracell sem Linx + 72 números do Linx sem venda) |
| Linx sem Floracell / Duplicidade / Conflito / Divergência de data | 0 |

Com a janela em 0 meses, as 911 passam a ser classificadas em definitivo: **839 Floracell sem Linx (R$ 98.808,70)** e 72 protocolos não localizados.

## 4. Tipos de pendência identificados

| Pendência | Quem resolve | Onde aparece |
|---|---|---|
| Protocolo vazio (509), nome (211), genérico (37), irregular (31) — R$ 93.226,33 | Loja: corrigir o lançamento no Linx | Aba **Pendências**, com ranking por loja (filial 3: 237; filial 1: 127) |
| Floracell sem Linx (839) | Financeiro e loja, com as sugestões | Conciliação → filtro "Floracell sem Linx" |
| Divergência de valor (39) | Financeiro | Conciliação → detalhe com as três fontes |
| Pendente de vínculo SaaS (9 `#`) | Vendedor: cadastrar ou completar o pedido do site | Pedidos (SaaS) |
| Protocolo não localizado (72 números) | Loja | Conciliação |

## 5. Regras financeiras e de identificação ainda não homologadas

1. **Tolerância de valor:** hoje é R$ 0,00. Qual é a aceita?
2. **Divergências de 70%:** 10 das 39 vendas têm o Linx registrando exatamente 70% do VALOR LIQUIDO. Parece desconto dado no balcão. É divergência real ou deve haver uma regra?
3. **Data de referência e tolerância em dias** (SaaS × EMISSAO). Hoje são só informativas.
4. **Janela de meses:** 1 mês (padrão, mais seguro) ou 0 (fecha o mês sem esperar o seguinte)?
5. **Nome depois da letra** (`3373070-T-DAPHINE`): está ativo e responde por cerca de 30 vendas. Confirmar.
6. **Prefixo `REQ`** (`REQ 3359654C`): hoje é erro operacional com sugestão. Deve virar regra?
7. **Exigir pedido na SaaS:** está desligado, porque a SaaS ainda não tem pedidos. Ligar quando os vendedores passarem a cadastrar.
8. **Venda em outro mês:** hoje é classificada como Divergência de data. Confirmar se deve ser tratada como conciliada com aviso.
9. **VALOR TOTAL LIQUIDO** e **ORIGEM** da Floracell: significado ainda pendente desde a Fase 1.

## 6. Resultado dos testes

| Suíte | Resultado |
|---|---|
| `tests/conciliacao.test.ts`: os 17 cenários obrigatórios mais variações (site sem `#`, número ambíguo, filial, exigir SaaS) | **22/22** |
| `tests/banco.test.ts`: migrações 0001+0002 no PGlite; importar → conciliar → gravar → reprocessar; idempotência; mudanças; imutabilidade; RLS; regras só por quem gerencia | **2/2** |
| `tests/importacao.test.ts` (Fase 1, inclusive com os arquivos reais) | **19/19** |
| **Total `npm test`** | **43/43** |
| `supabase/testes/testar_fase2.sql` no Supabase real | OK (rodado por você) |
| Typecheck, lint, build | ok |

**Verificado no navegador, com o Supabase real e os dados de outubro:**
- Processar outubro.
- Reprocessar com motor novo: execução nova, anterior no histórico.
- Reprocessar sem mudança: "Nada mudou", sem duplicar.
- Filtro por status e detalhe da divergência com o campo destacado.
- Pendências por loja.
- Regras: salvar habilitado para o seu papel.
- Nenhuma requisição com erro em nenhuma aba.

**Não exercitado no navegador:**
- Reprocessar após cadastrar um pedido na SaaS, porque o pedido ficaria no banco real. Esse caso está coberto no teste de banco.
- Importar novembro e setembro.
- Salvar regras.

## 7. Riscos e limitações

- **A SaaS está vazia.** Hoje a triangulação real é Linx × Floracell. Os cenários com SaaS (site, telefone, conflito de vínculo) estão testados, mas sem dados reais.
- **O Linx é por item e não tem data nem cliente.** A validação de data depende da SaaS. Se uma venda tiver dois itens com o mesmo protocolo, ela aparece como Duplicidade potencial (não há soma automática; não ocorreu em outubro).
- **O motor roda no navegador** de quem processa. Com cerca de 1.400 linhas por mês, leva poucos segundos. Volumes 10× maiores pedem levar o motor para uma Edge Function.
- **"Automático" depende de ação no app:** importar, salvar pedido ou reprocessar. Uma alteração feita direto no banco só entra no próximo processamento.
- **Sugestões** usam filial + valor (até 3 candidatos) ou o número escrito dentro do protocolo. Elas não conciliam nada; servem para investigação.
- As 911 vendas "Aguardando" só serão classificadas em definitivo quando setembro e novembro forem importados, ou se a janela for reduzida para 0.

**Fase 3 não iniciada**, aguardando a validação do motor pelo Financeiro.
