import { Component, type ErrorInfo, type ReactNode } from 'react';


/**
 * A fronteira onde um erro de render para.
 *
 * Sem ela, qualquer exceção durante o render derruba a árvore inteira e o
 * operador fica com a tela branca — sem mensagem, sem saber se perdeu o que
 * digitou, sem nada para contar a quem for consertar. Foi o que aconteceu com
 * a recursão do modal de edição: um componente quebrado apagou o sistema.
 *
 * Aqui o estrago fica contido na aba. O resto do sistema continua de pé, o
 * erro aparece escrito, e dá para tentar de novo sem recarregar a página.
 *
 * É uma classe porque o React só oferece captura de erro de render assim —
 * não existe equivalente em hook.
 */
interface Props {
  /** O nome do que falhou, para a mensagem dizer onde dói. */
  onde: string;
  children: ReactNode;
}

interface Estado {
  erro: Error | null;
}

export class Limite extends Component<Props, Estado> {
  state: Estado = { erro: null };

  static getDerivedStateFromError(erro: Error): Estado {
    return { erro };
  }

  componentDidCatch(erro: Error, info: ErrorInfo) {
    // O console serve a quem está com a aba aberta e sabe abri-lo. O
    // registro serve a quem for procurar depois — sem ele, "deu erro"
    // chegava como relato, sem mensagem, sem tela e sem hora.
    console.error(`[${this.props.onde}] erro de render:`, erro, info.componentStack);

  }

  /** Tentar de novo sem recarregar: o resto da sessão continua viva. */
  tentarDeNovo = () => this.setState({ erro: null });

  render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;

    return (
      <div className="rounded-xl bg-white px-6 py-8 text-center ring-1 ring-red-200">
        <p className="text-sm font-semibold text-red-800">
          A tela de {this.props.onde} falhou ao abrir.
        </p>
        <p className="mx-auto mt-1 max-w-lg text-sm text-slate-600">
          O resto do sistema continua funcionando — troque de aba e volte, ou tente de novo
          aqui. Nada do que já foi salvo se perdeu.
        </p>

        <p className="mx-auto mt-3 max-w-lg overflow-x-auto rounded-lg bg-slate-50 px-3 py-2
          text-left font-mono text-xs text-slate-600 ring-1 ring-slate-200">
          {erro.message || String(erro)}
        </p>

        <button
          type="button"
          onClick={this.tentarDeNovo}
          className="mt-4 rounded-lg bg-marinho-800 px-4 py-2 text-sm font-medium text-white
            transition-colors hover:bg-marinho-700"
        >
          Tentar de novo
        </button>
      </div>
    );
  }
}
