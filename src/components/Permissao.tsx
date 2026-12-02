import { createContext, useContext, type ReactNode } from 'react';
import { podeGerenciar } from '../lib/papeis';

/**
 * O papel de quem está usando, ao alcance de qualquer tela.
 *
 * Por contexto, e não por propriedade: as ações destrutivas estão espalhadas
 * em quatro telas e dentro de componentes fundos — a lista de cadastros, o
 * cartão do lançamento, a tabela do acompanhamento. Passar isso de mão em
 * mão obrigaria a mexer na assinatura de meia dúzia de componentes que não
 * têm nada a ver com permissão.
 *
 * O padrão é false: sem provedor, ninguém gerencia. É o lado seguro — no pior
 * caso um botão some e alguém pergunta, em vez de aparecer para quem não
 * deveria.
 */
const Contexto = createContext(false);

export function ProvedorDePapel({ papel, children }: {
  papel: string | null | undefined;
  children: ReactNode;
}) {
  return (
    <Contexto.Provider value={podeGerenciar(papel)}>
      {children}
    </Contexto.Provider>
  );
}

/** Esta pessoa pode excluir, inativar cadastro e mexer em limite? */
export const useGerencia = () => useContext(Contexto);
