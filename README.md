# Conciliação de Manipulados

Módulo para conciliar as vendas de manipulados entre **Linx (ERP)**, **Floracell**
(farmácia que manipula) e os **pedidos da SaaS interna**.

Projeto separado do Boleto e da conciliação de cartão, mas usa **o mesmo projeto
Supabase** (mesmo login, mesmas organizações, mesma RLS por `org_id`) e o mesmo visual.
Tudo no banco tem prefixo `mani_`; nenhuma tabela de outro módulo é alterada.

## Fases

| Fase | Escopo | Situação |
|---|---|---|
| 1 | Estrutura, importação, validação, normalização, armazenamento | Entregue e validada |
| 2 | Motor de conciliação, pendências, regras | Entregue ([relatório](FASE2-RELATORIO.md)) |
| 3 | Painel, vendas, central de pendências, baixa, auditoria, fechamento, relatórios | **Entregue — aguardando validação** ([relatório](FASE3-RELATORIO.md)) |

## Primeiros passos (para quem vai desenvolver)

1. Instale o **Node.js 22.6+** e clone o repositório.
2. `npm install`
3. **Testes rodam sem banco nenhum** (usam um Postgres embutido): `npm test`.
4. Para abrir o app, crie um **Supabase próprio** (gratuito em supabase.com), sem usar o de produção:
   1. No SQL Editor, rode `supabase/dev/0000_base_para_desenvolvimento.sql` e depois
      `supabase/migrations/0001` → `0004`, em ordem.
   2. Em Authentication → Providers, deixe **E-mail** ligado (ou configure o Google).
   3. Copie `.env.example` para `.env` e preencha a URL e a chave `anon` (Settings → API).
   4. `npm run dev`, abra http://localhost:5175, crie seu usuário e rode o trecho comentado
      no fim de `0000_base_para_desenvolvimento.sql` para se vincular a uma empresa de teste.
5. Arquivos reais da Linx/Floracell **não** estão no repositório (dados de clientes). Para
   testar a importação, use arquivos de exemplo ou peça uma amostra anonimizada.

## Rodar

```powershell
npm install
npm run dev          # http://localhost:5175
npm test             # testes de leitura/validação/normalização
npm run typecheck
npm run lint
```

Testes com os arquivos reais (opcional; eles não ficam no repositório):

```powershell
$env:MANI_LINX_REAL="C:\caminho\Arq_mani_10.xls"; $env:MANI_FLORACELL_REAL="C:\caminho\RELATORIO.xlsx"; npm test
```

Ver o resultado da validação de um arquivo sem gravar nada:

```powershell
node scripts/inspecionar.ts LINX 2026-10-01 "C:\caminho\Arq_mani_10.xls"
```

## Banco (uma vez)

1. No Supabase → SQL Editor, rode `supabase/migrations/0001_manipulados_fase1.sql`
   (pode rodar mais de uma vez; é idempotente).
2. Rode `supabase/migrations/0002_manipulados_fase2.sql`, `0003_manipulados_fase3.sql` e `0004_manipulados_pendencias_ocultas.sql`, nessa ordem.
3. Rode `supabase/testes/testar_fase1.sql` , `testar_fase2.sql`, `testar_fase3.sql` e `testar_0004.sql` — tem que terminar em “OK”. Ele desfaz tudo
   (rollback), não deixa dado de teste.
4. Para o login com Google em `localhost:5175` ou no endereço publicado, adicione a URL
   em Authentication → URL Configuration → Redirect URLs.

## Estrutura

```
src/lib/manipulados/   leitura, layouts, normalização, validação (TypeScript puro, testável em Node)
  planilha.ts          detecção de formato pelo conteúdo + leitura (SheetJS)
  normalizar.ts        identificadores, datas, valores, textos (original + normalizado)
  layouts.ts           layouts versionados Linx e Floracell
  abas.ts              inspeção de todas as abas, escolha da aba de detalhe
  linx.ts / floracell.ts  leitores + validação linha a linha
  importar.ts          preparação (antes de gravar) e payload
  api.ts               Supabase: Storage + função transacional + consultas
src/pages/             Painel, Importar, Pedidos (SaaS), Histórico, Layouts
supabase/migrations/   0001_manipulados_fase1.sql
supabase/testes/       testar_fase1.sql
tests/                 node:test
```

Detalhes da Fase 1 (estrutura de dados, layouts, problemas, pendências):
[FASE1-RELATORIO.md](FASE1-RELATORIO.md).
