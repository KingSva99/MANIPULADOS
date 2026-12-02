/**
 * Quem pode o quê.
 *
 * Até aqui todo mundo que entrava podia tudo: excluir em lote, inativar
 * cadastro, apagar boleto. Nada disso é trabalho de todo dia — o trabalho de
 * todo dia é lançar, copiar para o banco e marcar o que já saiu.
 *
 * A separação é só esta: operar e gerenciar. Dois papéis respondem a pergunta
 * que importa — "esta pessoa pode apagar isto?" — e três já exigiriam uma
 * tabela de permissões que ninguém vai manter.
 *
 * IMPORTANTE: isto é guarda-corpo, não cofre. Esconder um botão evita o
 * clique errado, que é o risco real de um time pequeno; não impede quem
 * souber chamar a API direto. A tranca de verdade é a policy no banco, e ela
 * depende de saber o formato exato da tabela de vínculos do outro sistema —
 * conferir isso antes é o que impede uma policy errada trancar todo mundo
 * para fora dos próprios dados.
 */

/**
 * Os papéis que gerenciam.
 *
 * Vindos da tabela de vínculos, que é compartilhada com a conciliação. Os
 * nomes variam entre sistemas, então a lista é generosa de propósito: um
 * papel desconhecido cai em operador, que é o lado seguro — no pior caso
 * alguém pede ajuda para excluir, em vez de excluir sem querer.
 */
const GERENCIAM = ['owner', 'admin', 'administrador', 'gestor', 'dono', 'proprietario'];

/** Pode excluir, inativar cadastro e mexer em limite. */
export function podeGerenciar(papel: string | null | undefined): boolean {
  const p = String(papel ?? '').trim().toLowerCase();
  return GERENCIAM.includes(p);
}

/**
 * O que dizer a quem não pode.
 *
 * Um botão que some sem explicação vira chamado. Esta frase vai no título do
 * controle desabilitado.
 */
export const SO_GESTOR = 'Só quem gerencia a empresa pode fazer isto.';
