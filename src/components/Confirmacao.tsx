import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Botao, Modal, RodapeModal } from './ui';

/**
 * "Tem certeza?", na cara do sistema.
 *
 * Era o `confirm()` do navegador: caixa cinza do sistema operacional, no meio
 * de um sistema com tipografia e cor próprias. Feio é o menor dos problemas.
 *
 * O que pesa é que o `confirm()` do Chrome oferece "impedir que esta página
 * crie mais diálogos" depois do segundo seguido — e quem marca isso sem ler
 * passa a ter todo `confirm()` respondido com "não", calado. As exclusões
 * simplesmente parariam de acontecer, sem erro e sem pista.
 *
 * Além disso ele não formata nada: negrito, lista e valor em destaque viram
 * texto corrido. Na pergunta "excluir 12 registros?" o número é a informação,
 * e ela merece estar visível.
 *
 * A promessa é o truque que mantém os pontos de chamada iguais ao que eram:
 *
 *     if (!await pedir({ titulo: 'Excluir?' })) return;
 *
 * em vez de `if (!confirm('Excluir?')) return;` — uma palavra de diferença,
 * e o resto da função continua lendo de cima para baixo.
 */

export interface PedidoDeConfirmacao {
  titulo: string;
  /** O corpo. Aceita JSX: o que importa pode vir em negrito. */
  mensagem?: ReactNode;
  /** O rótulo do botão que confirma. "Excluir" diz mais que "OK". */
  confirmar?: string;
  /** Ação destrutiva: o botão fica vermelho. */
  perigo?: boolean;
}

interface EmAberto extends PedidoDeConfirmacao {
  responder: (sim: boolean) => void;
}

export function useConfirmacao() {
  const [pedido, setPedido] = useState<EmAberto | null>(null);

  // Guardado em ref para `pedir` não mudar de identidade a cada render: ela
  // entra em dependências de hook em quem chama.
  const atual = useRef<EmAberto | null>(null);
  atual.current = pedido;

  const pedir = useCallback((p: PedidoDeConfirmacao) => new Promise<boolean>((resolve) => {
    setPedido({ ...p, responder: resolve });
  }), []);

  const fechar = useCallback((sim: boolean) => {
    atual.current?.responder(sim);
    setPedido(null);
  }, []);

  const dialogo = (
    <Modal
      aberto={Boolean(pedido)}
      // Fechar no X ou no Esc é dizer não. O silêncio nunca confirma nada:
      // quem fecha sem responder não quis fazer.
      aoFechar={() => fechar(false)}
      titulo={pedido?.titulo ?? ''}
      largura="max-w-md"
    >
      <div className="px-6 pb-5 text-sm leading-relaxed text-slate-700">
        {pedido?.mensagem}
      </div>

      <RodapeModal>
        <Botao variante="fantasma" onClick={() => fechar(false)}>Cancelar</Botao>
        <Botao
          variante={pedido?.perigo ? 'perigo' : 'primario'}
          onClick={() => fechar(true)}
        >
          {pedido?.confirmar ?? 'Confirmar'}
        </Botao>
      </RodapeModal>
    </Modal>
  );

  return { pedir, dialogo };
}
