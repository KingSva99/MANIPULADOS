# Fase 1 — Estrutura e importação · Relatório de entrega

Data: 25/11/2026 · Arquivos de referência: `Arq_mani_10.xls` (Linx) e `RELATÓRIO EXCEL OUTUBRO.xlsx` (Floracell), out/2026.

## 0. Auditoria (o que existia)

| Item | Achado |
|---|---|
| SaaS de referência | Central de Boletos (`E:\Boleto`): React 19 + Vite + Tailwind 4 + Supabase. Não foi alterada. |
| Banco | Supabase compartilhado com a conciliação de cartão. Tabelas `organizations`, `memberships`, função `auth_org_ids()`. |
| Autenticação | E-mail/senha e Google pelo Supabase Auth. A empresa vem de `memberships`. |
| Permissões | RLS por `org_id in (select auth_org_ids())`. Papéis `owner/admin/…` gerenciam e os demais operam (`papeis.ts`). |
| Uploads nos outros módulos | Convênios: o conteúdo vai para `jsonb` (`boletos_conv_arquivos.linhas`). Não usa Storage nem hash. |
| Auditoria | Gatilhos de histórico (`boletos_historico`), `criado_por default auth.uid()`. |
| Componentes reutilizados | `ui.tsx`, `Entrada.tsx` (login/empresa), `Permissao.tsx`, `Limite.tsx`, `Confirmacao.tsx`, `kpi.tsx`, `index.css` (paleta marinho), copiados para este projeto. |
| Registros de manipulados na SaaS | **Não existiam.** Foi criada a tabela `mani_pedidos`. |
| Impacto em outros módulos | Nenhum. Só há objetos novos com prefixo `mani_` e um bucket novo. |

## 1. Arquivos criados (`E:\Manipulados`)

```
package.json, vite.config.ts, tsconfig.json, eslint.config.js, index.html, .gitignore
README.md, FASE1-RELATORIO.md, .claude/launch.json
src/main.tsx, src/App.tsx, src/index.css
src/components/  ui.tsx, Entrada.tsx, Permissao.tsx, Limite.tsx, Confirmacao.tsx, kpi.tsx (copiados do Boleto), comum.tsx (novo)
src/lib/  supabase.ts, papeis.ts (copiados do Boleto), format.ts
src/lib/manipulados/  planilha.ts, normalizar.ts, tipos.ts, util.ts, layouts.ts, abas.ts, linx.ts, floracell.ts, importar.ts, api.ts
src/pages/  Painel.tsx, Importar.tsx, Pedidos.tsx, Historico.tsx, Layouts.tsx
supabase/migrations/0001_manipulados_fase1.sql
supabase/testes/testar_fase1.sql
scripts/inspecionar.ts, scripts/gerar-payload.ts
tests/importacao.test.ts
```

## 2. Arquivos modificados

Nenhum arquivo de outro projeto foi modificado. O Boleto e o CARD estão intactos, e os arquivos originais da Linx e da Floracell também (hash conferido antes e depois).

## 3. Estrutura de banco (`0001_manipulados_fase1.sql`)

| Tabela | Papel | Pontos de integridade |
|---|---|---|
| `mani_pedidos` | Pedidos da SaaS interna (SITE / TELEFONE) | SITE exige `protocolo_site`; TELEFONE exige `numero_venda` e não aceita protocolo; únicos: protocolo por empresa, venda por filial |
| `mani_arquivos` | Metadados do arquivo original (nome, tamanho, **sha256**, formato, caminho no Storage) | Único `(org, fonte, sha256)`: o mesmo arquivo entra uma vez só |
| `mani_lotes` | Uma importação confirmada (fonte + competência + **versão**) | Só um lote vigente por fonte/competência; a versão anterior vira `SUBSTITUIDO` e nunca é apagada |
| `mani_linx_registros` | Linhas do Linx: valor original + normalizado de cada campo, `original jsonb` com a linha inteira | Único `(lote, linha_origem)` |
| `mani_floracell_registros` | Linhas da Floracell. Os 3 valores monetários ficam separados | Único `(lote, linha_origem)` |
| `mani_import_erros` | Erros e alertas por linha ou por arquivo | — |
| `mani_confirmar_importacao(p jsonb)` | Grava arquivo, lote, registros e erros **numa transação** | Reimportação do mesmo hash devolve o lote existente; trava por fonte/competência; `security invoker` (vale a RLS) |
| Bucket `manipulados-arquivos` (privado) | Binário original em `<org>/<fonte>/<sha256>.<ext>` | Sem UPDATE/DELETE pelo app |

RLS: leitura e inserção limitadas à empresa do usuário. UPDATE só em `mani_pedidos` e `mani_lotes`. Ninguém apaga pelo app. Rastreabilidade: `criado_por` / `criado_em` em tudo, mais `linha_origem` e o hash do arquivo.

## 4. Layouts identificados

**Linx** (`linx-protocolo-manipulados-v1`). O arquivo é **SpreadsheetML 2003 (XML) com extensão .xls**, não um XLS binário. Tem uma aba. O título e “Período consulta: 01/10/2026 à 31/10/2026” ficam acima do cabeçalho (linha 3). No fim vêm a linha “Totais” e o rodapé `www.itecgyn.com.br`.

| Coluna | Conteúdo |
|---|---|
| Cd_emp | Empresa. Vem só na 1ª linha do grupo; as demais herdam (o original fica vazio e o normalizado herda) |
| Nr_protocolo_manipulado | Campo livre (ver problemas) |
| Nr_ecf | Cupom/venda no Linx |
| Cd_filial | 1–10, 12, 14, 501, 502, 503 |
| Qt_it | Sempre 1 neste arquivo |
| Vlr_it | Valor do item |

**Floracell** (`floracell-vendas-convenio-v1`). XLSX com uma aba (“Planilha1”). Linha 1: “DE 01/10/2026 ATE 31/10/2026”. Linha 2: cabeçalho. Colunas: VENDEDOR, CONVENIO, CLIENTE, VENDA, PREVISAO ENTREGA, EMISSAO, HORA, VALOR BRUTO, VALOR LIQUIDO, VALOR TOTAL LIQUIDO, DESCONTO APLICADO, NRPEDIDOECOMMERCE, ORIGEM. Datas e hora vêm como número serial do Excel.

## 5. Campos obrigatórios

- **Linx:** `Nr_protocolo_manipulado`, `Nr_ecf`, `Cd_filial`, `Vlr_it` (colunas). Por linha: Nr_ecf, Cd_filial e Vlr_it legível. Protocolo vazio gera **alerta**, não erro (37% das linhas).
- **Floracell:** `CONVENIO`, `CLIENTE`, `VENDA`, `EMISSAO`, `VALOR BRUTO`, `VALOR LIQUIDO`, `VALOR TOTAL LIQUIDO` (colunas). Por linha: VENDA, EMISSAO válida e os 3 valores legíveis. Convênio ou cliente vazio gera alerta.
- Cabeçalho localizado pelo **nome**, sem diferenciar acento ou maiúsculas, nunca pela posição.

## 6. Problemas encontrados (dados reais de outubro)

1. **O Linx não traz data, cliente nem número de venda separado.** Só Nr_ecf (cupom), filial e valor. O período vem apenas do cabeçalho do relatório.
2. **`Nr_protocolo_manipulado` é texto livre digitado no PDV**, em 1.369 linhas:

   | Forma | Linhas | Exemplo |
   |---|---|---|
   | Vazio | 509 | — |
   | Número | 436 | `3357918` |
   | Texto (nome) | 211 | `YAGO` |
   | Número + sufixo | 120 | `3357918-F`, `328904C` |
   | Misto | 63 | `232 ORÇ 3370547` |
   | Genérico (0, 1, 11111…) | 21 | `0` |
   | `#` + número | 9 | `#60205` |

3. **Na prática o campo guarda, na maioria das vezes, o número da VENDA da Floracell**, e não o protocolo do site: 519 protocolos do Linx contêm um VENDA da Floracell. Os `#6xxxx` estão na mesma faixa do `NRPEDIDOECOMMERCE` da Floracell (60790…), o que sugere que `#` = pedido do site. O sufixo de letra parece ser a inicial do vendedor (`3357918-F` ↔ vendedor FRANCIELI). **São hipóteses para homologar na Fase 2; nada disso foi aplicado como regra.**
4. **457 protocolos foram exportados pelo Linx como número.** Se havia zero à esquerda, ele já se perdeu no ERP. O sistema registra isso como alerta e não tenta reconstruir.
5. O Linx é **por item**. Há 2 cupons repetidos (mesma filial e Nr_ecf com protocolos diferentes), legítimos, e eles não foram marcados como duplicidade.
6. Na Floracell, **a filial só existe dentro do texto do CONVENIO** (“Kalug 001 …”). O sistema guarda os dois valores: `001` original e `1` normalizado. A filial 503 usa uma numeração de VENDA de 6 dígitos (328781) e as demais de 7, por isso a chave de duplicidade é filial + venda.
7. **Os 3 valores monetários não são equivalentes.** Somas: bruto R$ 170.986,30 · líquido R$ 157.137,50 · total líquido R$ 86.301,50. Em geral, total líquido = líquido × (1 − desconto%). **7 linhas fogem dessa regra** (alerta informativo). O que o “total líquido” significa (repasse? custo?) precisa ser confirmado.
8. ORIGEM (0, 2, 3, 5) tem significado desconhecido. Foi guardado como veio.
9. Volume: Linx 1.369 itens (R$ 160.414,58, igual à linha “Totais”) e Floracell 1.339 vendas. A diferença é assunto da Fase 2.
10. Não existiam registros de manipulados na SaaS. Os pedidos passam a ser cadastrados na tela “Pedidos (SaaS)”; não há integração automática com o site.

## 7. Resultado dos testes

| Teste | Como | Resultado |
|---|---|---|
| Unitários e de arquivo (19) | `npm test`, com fixtures sintéticas e os 2 arquivos reais | **19/19 ok** |
| Arquivo válido / inválido / extensão / vazio / corrompido (falha no meio da leitura) | idem | ok |
| Colunas ausentes (Linx e Floracell) | idem | ok: bloqueia e lista as colunas |
| Zeros à esquerda (texto) | idem e no banco | ok: `000123`, `0003357285` preservados |
| Múltiplas abas (resumo ignorado; 2 abas de detalhe bloqueiam) | idem | ok |
| Duplicadas, vazias, inválidas | idem | ok |
| Reimportação do mesmo arquivo | hash/caminho idênticos e, no banco, retorno `duplicado: true` sem novas linhas | ok |
| Nova versão do arquivo | v2 criada, v1 `SUBSTITUIDO` com registros preservados | ok |
| Falha durante a gravação | erro no meio da função: nenhum arquivo nem lote sobra | ok |
| Preservação dos originais | sha256 e data de modificação dos arquivos reais iguais antes e depois | ok |
| Migração idempotente | aplicada 2× | ok |
| Ponta a ponta com o payload real | Linx 1.369 + Floracell 1.339 gravados; soma Linx = R$ 160.414,58; reimportação não duplicou | ok |
| RLS | usuário de outra empresa não vê lotes | ok |
| Typecheck, lint, build | `tsc`, `eslint`, `vite build` | ok |
| Tela de login no navegador | `npm run dev` | renderiza sem erros no console |

**No Supabase real (25/11/2026, depois de aplicada a migração):**

| Teste | Resultado |
|---|---|
| `supabase/testes/testar_fase1.sql` | OK |
| Importar Linx pela tela | 1.369 registros gravados, v1, soma R$ 160.414,58 = linha "Totais" |
| Importar Floracell pela tela (~1,7 MB numa chamada) | 1.339 registros gravados, v1 |
| Reimportar o mesmo arquivo do Linx com outro nome | "já tinha sido importado"; nada duplicado. O Storage responde 400 "já existe", e isso é esperado e tratado |
| Baixar o original pelo Histórico | SHA-256 idêntico ao arquivo enviado (Linx e Floracell) |
| Detalhe da validação no Histórico | ok |
| Período errado (setembro com o arquivo de outubro) | "Com erros", botão Confirmar desabilitado |
| Pedidos: validação do formulário (site sem protocolo, telefone sem venda) | ok. Nenhum pedido foi gravado, para não deixar dado de teste no banco |
| Painel | mostra as duas fontes importadas em out/2026 |

Ficaram no banco real apenas os 2 lotes reais de outubro (v1 de cada fonte). A troca de versão (v2 substituindo a v1) foi testada só no script SQL com rollback e no PGlite, para não criar versões de teste no banco real.

## 8. Pendências técnicas

1. ~~Aplicar a migração e testar as telas~~ — feito em 25/11/2026.
2. Incluir a URL publicada nas Redirect URLs do Supabase quando houver deploy (`http://localhost:5175/**` já incluída). Sem isso, o Google devolve o usuário para o Site URL, que é a conciliação de cartão.
3. Homologar com a operação as hipóteses do item 6.3 (o que é `#`, o que é sufixo, protocolo × venda Floracell) antes da Fase 2.
4. Confirmar com a Floracell o significado de VALOR TOTAL LIQUIDO e de ORIGEM.
5. O payload vai numa chamada só (~1,7 MB para a Floracell de outubro). Arquivos ~10× maiores exigiriam gravação em partes, mantendo a atomicidade.
6. Se a função falhar depois do upload, o original fica no Storage sem lote. É inofensivo, porque a nova tentativa reutiliza o mesmo caminho, mas não há limpeza automática.
7. A policy permite UPDATE direto em `mani_lotes` pelo cliente (padrão do Boleto). Dá para restringir a mudança de status a uma função, se for desejado.
8. Os layouts são definidos no código e versionados; a tela só exibe. A edição pela tela fica para quando surgir uma segunda variação real de relatório.
9. Bundle de 880 KB por causa da biblioteca de planilhas (SheetJS 0.20.3). Dá para carregá-la sob demanda.
10. Repositório git e deploy (Cloudflare, como o Boleto) ainda não foram configurados.
