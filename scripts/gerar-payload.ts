/** Gera o JSON que a tela enviaria a mani_confirmar_importacao (para testes de banco). Não grava nada. */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { prepararImportacao, caminhoStorage, montarPayload } from '../src/lib/manipulados/importar.ts';
import type { Fonte } from '../src/lib/manipulados/tipos.ts';

const [fonte, comp, caminho, org, saida] = process.argv.slice(2);
const prep = await prepararImportacao(fonte as Fonte, comp, { nome: basename(caminho), bytes: new Uint8Array(readFileSync(caminho)) });
if (!prep.ok) throw new Error(JSON.stringify(prep.ocorrencias));
writeFileSync(saida, JSON.stringify(montarPayload(org, prep, caminhoStorage(org, prep.fonte, prep.arquivo.sha256, prep.arquivo.extensao))));
