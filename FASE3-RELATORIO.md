# Fase 3 — Gestão financeira, pendências e relatórios · Relatório de entrega

Data: 25/11/2026 · Verificado no Supabase real com Linx e Floracell de out/2026.

## 0. Regras homologadas nesta rodada

| Pergunta | Resposta | Como ficou |
|---|---|---|
| Tolerância de valor | Sem tolerância | R$ 0,00 |
| Linx com 70% do líquido | Desconto de funcionário existe, no máximo 30% | A divergência traz a explicação "compatível com desconto de funcionário" ou "acima do limite". Por padrão **continua divergência** para o Financeiro confirmar e dar baixa como *Divergência justificada*. Nas Regras é possível mudar para *conciliado com aviso* (ver item 8) |
| Data | Não importa, só o mês | Regra de data desligada; a competência é conferida |
| Janela de meses | Manter | 1 mês antes e depois |
| Nome depois da letra | Ignorar | `3373070-T-DAPHINE` → 3373070 |
| Venda em outro mês | Conciliado com aviso | Status CONCILIADO + aviso "Competência diferente" |
| Prefixo `REQ` e "Exigir SaaS" | Não entendidos | Mantidos como estavam (ver item 8) |

## 1. Funcionalidades implementadas

- **Painel:**
  - 7 indicadores reais: vendas analisadas, conciliadas (e quantas com aviso), % conciliado, pendentes, aguardando vínculo, valor conciliado e valor pendente.
  - Situação dos arquivos: nome, período, registros, data da importação, versão e aviso quando os períodos não batem ou falta uma fonte.
  - Estado do processamento: atualizado, desatualizado, não processado ou fechado.
  - Distribuição das pendências; cada linha abre os registros.
- **Vendas:**
  - Pesquisa por venda, protocolo (com ou sem `#` e letra final) ou cliente.
  - Filtros por status, origem, loja e "só com aviso".
  - Ordenação por número, valor, diferença, data ou status; paginação de 100 por página.
  - Exportação em Excel ou CSV do que estiver filtrado.
- **Detalhamento:**
  - SaaS, Linx e Floracell lado a lado, com a marcação ✓ confere, ≠ diverge e ? ausente.
  - Motivo exato da classificação, avisos, registros originais (linha do arquivo, valor como veio) e sugestões de correspondência.
- **Central de pendências:**
  - Categorias clicáveis; colunas: identificação, protocolo, origem, loja, tipo, identificada em, dias em aberto, responsável, situação e valor.
  - Ordenação por mais antigas, mais recentes, maior valor ou tipo.
  - Aba "Erros operacionais por loja".
- **Tratamento individual:** descrição, três fontes, possíveis causas, histórico, ação necessária. Permite registrar tratativa (justificativa, responsável, evidência, próxima ação, observações), baixa manual e reabertura.
- **Baixa manual:**
  - Seis tipos: correção de vínculo, correção na origem, divergência justificada, registro cancelado, duplicado confirmado, exceção aprovada.
  - Cada categoria só aceita os tipos que fazem sentido para ela; exceção aprovada só pelo Administrador.
  - Motivo e justificativa (mínimo de 15 caracteres) obrigatórios.
  - **Não altera a conciliação nem os arquivos.**
- **Ciclo automático das pendências:** criadas e atualizadas a cada processamento. Ficam resolvidas automaticamente quando a venda concilia e são reabertas automaticamente se voltarem a aparecer, ou se a natureza mudar depois de uma baixa.
- **Histórico/Auditoria:**
  - Registra importações, processamentos, pedidos cadastrados, vínculos alterados (antes → depois), pendências abertas, resolvidas e reabertas, tratativas, baixas, fechamentos, reaberturas de período e regras alteradas (antes → depois).
  - Cada evento tem data, usuário (e-mail), registro afetado e justificativa. Exportável.
- **Fechamento do período:**
  - Verificação com itens críticos: arquivos do mês, processamento feito e posterior a qualquer mudança, meses vizinhos importados, conflitos e duplicidades resolvidos ou justificados.
  - Pendências comuns em aberto não impedem o fechamento: entram como remanescentes.
  - Fotografia com totais, contagens, lotes, regras, versão do motor e situação de cada pendência.
  - Enquanto fechado, importação, reprocessamento e baixa ficam bloqueados.
  - Reabertura só pelo Administrador, com justificativa; a versão anterior fica preservada e o novo fechamento vira v2.
- **Relatórios:**
  - Resumo executivo, analítico, pendências e indicadores de desempenho.
  - Indicadores: evolução do % conciliado e das pendências, tempo médio de resolução, pendências por categoria e por loja, reincidência (mesma loja e mesmo problema em mais de um mês).
  - Excel completo (uma aba por relatório) e CSV por seção (`;`, UTF-8 com BOM, para o Excel em português).
- **Papéis:**

  | Papel | Vem de `memberships.role` |
  |---|---|
  | Administrador | owner, admin, administrador, dono, proprietario |
  | Financeiro | financeiro |
  | Gerente | gerente, gestor |
  | Vendedor | qualquer outro |

  Sem tabela de permissões paralela. O papel aparece no topo do app.

## 2. Telas

Painel · Vendas · Pendências (Central + Erros por loja) · Fechamento · Relatórios — e, à direita do menu: Importar · Pedidos (SaaS) · Histórico (Auditoria + Importações) · Regras · Layouts.

## 3. Estrutura de banco (`0003_manipulados_fase3.sql`)

| Objeto | Papel |
|---|---|
| `mani_papel(org)`, `mani_exigir_papel()` | Papel do usuário a partir de `memberships` |
| `mani_eventos` + `mani_evento()` | Auditoria; escrita só por funções do banco; `mani_evento` revogada da API |
| `mani_pendencias`, `mani_pendencia_tratativas` | Pendência persistente por (empresa, mês, chave) e tratativas, só acrescentadas |
| `mani_sincronizar_pendencias()` | Chamada a cada processamento: abre, atualiza, resolve e reabre |
| `mani_baixar_pendencia`, `mani_reabrir_pendencia`, `mani_registrar_tratativa` | Conferem papel, justificativa, tipo × categoria e período fechado |
| `mani_fechamentos` + `mani_verificar_fechamento`, `mani_fechar_periodo`, `mani_reabrir_periodo` | Fechamento versionado com fotografia |
| Gatilhos | Evento em importação, processamento, pedido e regra; bloqueio de importação e processamento em período fechado; importação só por Financeiro ou Administrador |
| `mani_conciliacao_resultados` | Novas colunas `avisos` e `data_referencia` |
| RLS | Leitura por empresa; **nenhuma** policy de escrita nas tabelas novas (tudo via funções); regras só pelo Administrador |

## 4. Fluxos de resolução

1. A importação ou a alteração de um pedido dispara o reprocessamento. As pendências aparecem e são atualizadas sozinhas.
2. Gerente ou Financeiro registram tratativas (responsável, próxima ação, evidência), e a pendência passa para **Em análise**.
3. A correção na origem (Linx reexportado, pedido completado na SaaS) é seguida de reprocessamento. A venda concilia e a pendência fica **Resolvida** automaticamente.
4. O que não se corrige (desconto autorizado, venda cancelada, duplicidade confirmada) recebe **baixa manual** do Financeiro, com tipo, motivo e justificativa.
5. Se a baixa não se sustentar, há **reabertura** com justificativa. Também há reabertura automática quando um novo arquivo muda a natureza da pendência.
6. O **fechamento** sai quando os itens críticos estão ok. Reabrir exige o Administrador.

## 5. Regras de auditoria

- Eventos, resultados, mudanças, tratativas e fechamentos não são alterados nem apagados pelo app: não existe policy de UPDATE ou DELETE e a escrita é só pelas funções. Os testes provam que tentativas diretas não têm efeito.
- Toda decisão humana guarda autor, data e hora, situação anterior, situação final e justificativa.
- A conciliação nunca é alterada à mão; a baixa age sobre a pendência.
- Fechamentos anteriores ficam com situação REABERTO e motivo; nunca são sobrescritos.

## 6. Testes executados

| Suíte | Cobre | Resultado |
|---|---|---|
| `banco-fase3.test.ts` (PGlite, todas as migrações) | 1 abertura · 2/3 baixa e baixa sem justificativa · 4/12 permissões por perfil · 5/6 reabertura e histórico imutável · 7 fechamento com pendências · 8 reabertura de período · 13 integridade após reprocessamento | **7/7** |
| `gestao.test.ts` | 9 consistência dos indicadores · 10 exportação CSV/XLSX · 11 filtros e pesquisa · paridade tela × banco nas regras de baixa | **5/5** |
| `conciliacao.test.ts` | Motor + regras novas (outro mês com aviso, desconto de funcionário) | **23/23** |
| `banco.test.ts`, `importacao.test.ts` | Fases 1 e 2 (sem regressão) | **21/21** |
| **`npm test`** | | **56/56** |
| `testar_fase3.sql` no Supabase real | | OK (rodado por você) |

**No navegador, Supabase real, outubro:**
- Reprocessamento com o motor v2 e papel "Administrador" reconhecido.
- Painel: 461 + 836 + 911 = 2.208, consistente.
- Clique na distribuição abre as pendências filtradas; o tratamento mostra as três fontes com ✓ e ≠ e oferece só as baixas compatíveis.
- Botão de confirmar desabilitado sem justificativa.
- Fechamento bloqueado pelos 911 que aguardam arquivo.
- Relatórios com totais iguais ao Painel.
- Excel completo (5 abas) e CSV de pendências (836 linhas) gerados.
- Auditoria registrando o processamento.
- Nenhuma requisição com erro.

**Não exercitado no navegador:**
- Baixa, tratativa, fechamento e reabertura de verdade, para não deixar decisões fictícias na auditoria real. Estão cobertos pelos testes de banco.
- Testes com usuários de outros papéis, porque só existe o seu login.

## 7. Problemas encontrados

- As importações de outubro foram feitas antes da 0003, por isso a Auditoria só tem eventos a partir de 25/11/2026 às 17:09.
- **Outubro não pode ser fechado ainda:** 911 vendas aguardam setembro e novembro, por causa da janela de 1 mês. É o comportamento correto, mas bloqueia o fechamento até esses arquivos chegarem.
- 788 dos 836 pendentes são erro operacional de protocolo no Linx. O % conciliado (35,5%) só melhora com correção na loja.

## 8. Pontos ainda pendentes

1. **Desconto de funcionário** (o que você chamou de 70%): a pergunta é se toda venda com o Linx até 30% abaixo do líquido deve ser conciliada automaticamente ("com aviso"), ou se o Financeiro confirma uma a uma e dá baixa como "Divergência justificada". O padrão é a segunda opção, porque o sistema não sabe se o cliente era funcionário. São 10 vendas em outubro.
2. **Prefixo `REQ`:** existe um lançamento com protocolo `REQ 3359654C`, e 3359654 é uma venda da Floracell. Hoje é erro operacional com sugestão. A pergunta é se textos como "REQ" antes do número devem ser ignorados como a letra final.
3. **"Exigir pedido na SaaS":** hoje uma venda concilia só com Linx + Floracell, porque a SaaS ainda não tem pedidos. Ligando essa opção, toda venda precisará também do pedido cadastrado na aba Pedidos (SaaS) para conciliar. Recomendo ligar só quando os vendedores estiverem cadastrando.
4. **Restrição por loja** (gerente vê só a loja dele, vendedor só os próprios registros): a SaaS não tem vínculo usuário → loja. Hoje todos da empresa veem todas as lojas; as ações já respeitam o papel.
5. O motor roda no navegador e grava o resultado via função do banco. Um usuário mal-intencionado com acesso à API poderia gravar um resultado forjado. Resolver isso exige levar o motor para uma Edge Function.
6. Publicação (deploy, como o Boleto no Cloudflare) e repositório git ainda não configurados.

## 9. Avaliação técnica final

- **Pronto para uso pelo Financeiro com dados reais:** importação, triangulação, pendências, baixa justificada, auditoria, fechamento versionado e relatórios funcionam no Supabase real.
- **Integridade:** a integridade crítica (justificativas, papéis, imutabilidade, bloqueio de período fechado) é garantida no **banco**, não só na tela, e coberta por testes automatizados com as migrações reais.
- **Limitações:** as maiores são o item 5 (motor no cliente) e o item 4 (restrição por loja).
- **Fechamento de outubro:** depende de importar setembro e novembro, ou de reduzir a janela.

## Atualização — 25/11/2026 (respostas finais e plataforma)

- **Desconto de funcionário** (até 30% do VALOR LIQUIDO): passa a ser **conciliado com aviso**. São 18 vendas em outubro.
- **Texto junto ao número** (`REQ 3359654C`, `ORÇ 3364313`, `ORÇAMENTO 3369037`, `3373070-T-DAPHINE`): o texto é ignorado e vale só o número, desde que haja **um único** número. Isso conciliou mais 43 vendas e revelou 1 duplicidade real: a venda 3374676 foi lançada nas lojas 501 e 10.
- **Outubro com o motor v2.1:** 492 conciliadas (38,1%), 23 divergências de valor, 801 pendentes e 898 aguardando arquivo. Mudaram 58 vendas, e as pendências correspondentes foram resolvidas automaticamente.
- **Plataforma:** os 4 protocolos do site na tela "Vendas completas da filial" (60205, 60482, 60448, 60513) batem exatamente com o Linx (`#…`) e com a Floracell (venda e valor). Com a integração, o cenário do site concilia de ponta a ponta.

## Atualização — 26/11/2026 (regras de casamento exato)

- **Conciliado só com casamento exato:** número da venda, loja, protocolo (pedido do site) e valor. Exceções homologadas: desconto de funcionário de **exatamente 30%** do VALOR LIQUIDO (conciliado com aviso; qualquer outro desconto é erro operacional, tolerância só de 1 centavo de arredondamento) e venda lançada em outro mês (conciliado com aviso).
- **Mesmo número em lojas diferentes não é duplicidade.** Concilia só o lançamento da loja onde a venda existe na Floracell. O outro vira **"Venda não localizada na Floracell"** (pendência, sem categoria especial). Caso real: 3374676 é da loja 501; "ORÇ 3374676" na loja 10 ficou como venda não localizada.
- **Número que não existe na Floracell** passa a ser "Venda não localizada na Floracell" (76 em out/2026). "Protocolo não localizado" ficou só para erro de digitação do protocolo: vazio, nome, genérico ou irregular (768).
- **Sugestões de correspondência** continuam como ajuda para investigar, e a venda permanece pendente. Nenhuma sugestão concilia.
- Rótulos: "Linx sem Floracell" → **Venda não localizada na Floracell**; "Floracell sem Linx" → **Venda não localizada no Linx**.

## Atualização — 26/11/2026 (pendências que podiam passar despercebidas) · migração 0004

1. **Linha inválida do arquivo vira pendência** "Registro inválido no arquivo" (status `REGISTRO_INVALIDO`), com o dado que falta. Antes ela era ignorada pelo motor.
2. **Registro que some numa reimportação** não é mais "resolvido automaticamente": vira **"Sumiu do arquivo"** (`A_CONFIRMAR`) e bloqueia o fechamento até ser conferido (baixa). Quando o registro só passou a fazer parte de outro resultado (protocolo corrigido, pedido completado), continua resolvendo sozinho. A identidade é natural: loja + cupom no Linx, loja + venda na Floracell.
3. **Fechamento com a regra "só o mês"** mostra o aviso "Mês seguinte importado" (não bloqueia).
4. **Total líquido da Floracell fora do padrão** (ex.: R$ 0,10) vira aviso na venda conciliada e observação na venda não localizada.
5. **Relatórios → "Pendências por loja"**: Excel com uma aba de resumo e uma aba por loja (o que aconteceu, cupom, protocolo digitado, venda, valor, dias em aberto, o que fazer).
