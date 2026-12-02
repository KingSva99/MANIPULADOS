import { createContext, useContext, type ReactNode } from 'react';
import type { Papel } from '../lib/manipulados/gestao/pendencias';

/**
 * Papel no módulo (Administrador, Financeiro, Gerente, Vendedor), vindo do
 * banco (mani_papel), que o deriva da tabela de vínculos já existente.
 * A tela só esconde o que o banco recusaria — quem decide é o banco.
 */
const Contexto = createContext<Papel>('NENHUM');

export function ProvedorPapelModulo({ papel, children }: { papel: Papel; children: ReactNode }) {
  return <Contexto.Provider value={papel}>{children}</Contexto.Provider>;
}

export const usePapel = () => useContext(Contexto);
