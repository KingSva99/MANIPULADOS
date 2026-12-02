import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useGerencia } from './Permissao';

// ------------------------------------------------------------------ botão

type VarianteBotao = 'primario' | 'azul' | 'secundario' | 'fantasma' | 'perigo';

const ESTILO_BOTAO: Record<VarianteBotao, string> = {
  primario: 'border border-marinho-800 bg-marinho-800 font-semibold text-white hover:border-marinho-900 hover:bg-marinho-900',
  // A ação que leva adiante no fluxo de convênios, e só ela. Variante própria
  // porque sobrescrever a cor pelo className não funciona: entre duas
  // utilitárias de mesma especificidade quem vence é a ordem no CSS, não a
  // ordem no atributo.
  //
  // O azul combina com as etapas numeradas do topo daquele fluxo: ali ele quer
  // dizer "avança uma etapa". Em qualquer outra tela ele vira um segundo
  // primário sem significado, e a tela passa a ter duas cores disputando o
  // papel de ação principal — era o que acontecia antes em Cadastros,
  // Relatório e Resumo.
  azul: 'border border-marinho-800 bg-marinho-800 font-semibold text-white hover:border-marinho-900 hover:bg-marinho-900',
  secundario: 'border border-slate-200 bg-white text-slate-600 hover:border-marinho-700 hover:text-marinho-700',
  fantasma: 'border border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  perigo: 'border border-transparent text-red-700 hover:bg-red-50',
};

/**
 * Três tamanhos, e nenhum quarto.
 *
 * Antes havia um tamanho só, e seis telas o corrigiam por fora — px-6 py-2.5,
 * px-5 py-2.5, px-4 py-2.5, px-4 py-2, px-3 py-2, py-2. O mesmo botão saía
 * com seis alturas, e nenhuma delas por decisão: cada uma era o ajuste que
 * pareceu certo naquela tela, naquele dia.
 */
type TamanhoBotao = 'pequeno' | 'medio' | 'grande' | 'bloco';

const TAMANHO_BOTAO: Record<TamanhoBotao, string> = {
  /** Dentro de linha de tabela, ao lado de texto corrido. */
  pequeno: 'px-3 py-[5px] text-[0.72rem]',
  /** O padrão: barras de ação, rodapé de modal, filtros. */
  medio: 'px-3.5 py-2 text-[0.8rem]',
  /** A ação que conclui um passo — continuar, cancelar o passo. */
  grande: 'px-[18px] py-[9px] text-[0.85rem]',
  /**
   * O que fecha um formulário inteiro: Gerar boleto, Lançar boleto.
   *
   * Ocupa a largura toda porque é o fim do caminho — não há o que escolher ao
   * lado dele. A largura faz parte do tamanho, e não da tela, senão as duas
   * telas que o usam voltam a declarar `w-full` cada uma por conta própria.
   */
  bloco: 'w-full px-5 py-3 text-base',
};

export function Botao({
  variante = 'secundario',
  tamanho = 'medio',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: VarianteBotao;
  tamanho?: TamanhoBotao;
}) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium
        transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50
        focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-marinho-700
        ${TAMANHO_BOTAO[tamanho]} ${ESTILO_BOTAO[variante]} ${className}`}
    />
  );
}

// ------------------------------------------------------------------ campos

const CLASSE_ENTRADA = `rounded-md border border-slate-200 bg-white px-3 py-2 text-[0.82rem] text-slate-900
  transition-shadow placeholder:text-slate-500
  focus:outline-none focus:border-marinho-700 focus:ring-2 focus:ring-marinho-700/10`;

export function Entrada({ className = '', ...props }: React.ComponentPropsWithRef<'input'>) {
  return <input {...props} className={`${CLASSE_ENTRADA} ${className}`} />;
}

export function AreaTexto({ className = '', ...props }: React.ComponentPropsWithRef<'textarea'>) {
  return <textarea {...props} className={`${CLASSE_ENTRADA} w-full resize-y ${className}`} />;
}

export function Selecao({ className = '', ...props }: React.ComponentPropsWithRef<'select'>) {
  return <select {...props} className={`${CLASSE_ENTRADA} cursor-pointer pr-8 ${className}`} />;
}

export function Campo({
  rotulo, dica, children, className = '',
}: { rotulo: string; dica?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-[0.68rem] font-semibold tracking-[.08em] text-slate-500 uppercase">{rotulo}</span>
      {children}
      {dica ? <span className="text-xs text-slate-500">{dica}</span> : null}
    </label>
  );
}

// --------------------------------------------------------------- etiquetas

export function Etiqueta({ children, cor = 'cinza' }: { children: ReactNode; cor?: string }) {
  const cores: Record<string, string> = {
    cinza: 'bg-slate-100 text-slate-500 border-slate-200',
    ambar: 'bg-amber-50 text-amber-700 border-amber-200',
    // O status comunica sem disputar com o valor: fundo quase branco, borda
    // fraca, e o verde só no texto.
    verde: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    vermelho: 'bg-red-50 text-red-700 border-red-200',
    azul: 'bg-marinho-50 text-marinho-700 border-marinho-200',
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-[3px] text-[0.7rem]
      font-semibold tracking-[.02em] whitespace-nowrap ${cores[cor] ?? cores.cinza}`}>
      {children}
    </span>
  );
}

// --------------------------------------------------------------- cabeçalhos

/**
 * O nome de um bloco dentro da tela.
 *
 * Havia três escritas para este mesmo papel — slate-500 semibold, marinho-700
 * semibold e slate-500 medium — além de duas telas que escreviam o nome do
 * bloco em caixa baixa, como título de cartão. O operador via "ÚLTIMOS
 * LANÇADOS" em Lançar e "Últimos lançados" em Fornecedores: o mesmo painel,
 * com o mesmo conteúdo, anunciado de dois jeitos.
 *
 * Marinho em vez de cinza porque o nome do bloco é estrutura da página, não
 * legenda de campo; o cinza fica para a legenda, que é um degrau abaixo.
 */
export function Secao({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <h2 className={`text-[0.68rem] font-semibold tracking-[.08em] text-slate-500 uppercase ${className}`}>
      {children}
    </h2>
  );
}

/**
 * O título de um cartão que explica o que fazer ali — o passo de um fluxo, o
 * formulário de lançamento. Vem com uma linha de apoio, e é por isso que não
 * é a Secao: tem o que dizer além do nome.
 */
export function TituloCartao({ titulo, descricao, children, className = '' }: {
  titulo: string; descricao?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="font-display text-[0.95rem] font-bold tracking-[-0.01em] text-slate-900">{titulo}</h2>
        {descricao ? <p className="mt-0.5 text-[0.82rem] text-slate-600">{descricao}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** Cabeçalho de tela: título, o que ela faz, e a ação à direita. */
export function Cabecalho({ titulo, descricao, acao }: {
  titulo: string; descricao: string; acao?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="font-display text-[1.35rem] font-[660] tracking-[-0.02em] text-slate-900">{titulo}</h1>
        <p className="mt-1 text-[0.82rem] leading-snug text-slate-600">{descricao}</p>
      </div>
      {acao}
    </div>
  );
}

// ---------------------------------------------------------------- tabelas

/**
 * A régua das tabelas.
 *
 * Havia dezoito combinações de padding entre cabeçalho e célula — px-3 e px-4,
 * py-2 e py-2.5 — misturadas dentro da mesma tela. Como a diferença é de dois
 * pixels, ninguém vê o erro; vê só que as colunas de duas tabelas vizinhas não
 * se alinham e não sabe dizer por quê.
 */
export const CABECALHO_TABELA = 'border-b border-slate-200 px-3.5 py-[11px] text-[0.65rem] font-semibold tracking-[.07em] text-slate-500 uppercase whitespace-nowrap';
export const CELULA_TABELA = 'px-3.5 py-2.5 text-[0.82rem] whitespace-nowrap';

// ------------------------------------------------------------------- modal

/**
 * A pilha de modais abertos.
 *
 * Modal dentro de modal acontece — o cadastro de convênios abre por cima do
 * fluxo, e editar um convênio abre por cima dele. Sem a pilha, dois problemas
 * silenciosos: o Esc fecha os dois de uma vez (os dois escutam o mesmo
 * document, e parar a propagação entre eles não funciona), e o de dentro, ao
 * fechar, devolve o scroll da página com o de fora ainda aberto.
 */
const pilhaDeModais: symbol[] = [];

export function Modal({
  aberto, aoFechar, titulo, subtitulo, largura = 'max-w-2xl', children,
}: {
  aberto: boolean;
  aoFechar: () => void;
  titulo: string;
  subtitulo?: ReactNode;
  largura?: string;
  children: ReactNode;
}) {
  const caixa = useRef<HTMLDivElement>(null);

  // Quem chama o modal costuma passar uma função declarada no corpo do
  // componente, que é nova a cada render. Guardando numa ref, o efeito abaixo
  // depende só de `aberto` — senão ele rodava a cada tecla digitada e jogava o
  // foco de volta no primeiro campo, no meio da digitação.
  const fecharRef = useRef(aoFechar);
  fecharRef.current = aoFechar;

  const meuLugar = useRef(Symbol('modal'));
  const [nivel, setNivel] = useState(0);
  const tituloId = useId();
  /** Para onde o foco volta quando este modal fechar. */
  const foco = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!aberto) return;

    const marca = meuLugar.current;
    pilhaDeModais.push(marca);
    setNivel(pilhaDeModais.length);

    const aoTeclar = (e: KeyboardEvent) => {
      // Só o de cima responde ao Esc.
      if (e.key === 'Escape' && pilhaDeModais.at(-1) === marca) fecharRef.current();

      // E só o de cima prende o Tab. Sem isto o foco sai do modal e vai parar
      // nos campos da tela de trás — que estão visualmente inalcançáveis, mas
      // continuam na ordem de tabulação.
      if (e.key !== 'Tab' || pilhaDeModais.at(-1) !== marca) return;

      const focaveis = caixa.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]),'
        + ' textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focaveis || focaveis.length === 0) return;

      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      const atual = document.activeElement;

      if (e.shiftKey && (atual === primeiro || atual === caixa.current)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && atual === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    };

    // Quem estava em foco antes de abrir. Sem guardar, fechar o modal joga o
    // foco no começo da página, e quem usa teclado refaz o caminho inteiro
    // para voltar ao botão que acabou de clicar.
    foco.current = document.activeElement as HTMLElement | null;

    document.addEventListener('keydown', aoTeclar);
    document.body.style.overflow = 'hidden';

    // Foca o primeiro campo: o operador já começa digitando. Sem campo
    // marcado, foca a própria caixa — senão o foco fica na página de trás, e
    // o Tab sai passeando por botões que estão atrás do fundo escurecido.
    const primeiro = caixa.current?.querySelector<HTMLElement>('[data-foco]');
    (primeiro ?? caixa.current)?.focus();

    return () => {
      document.removeEventListener('keydown', aoTeclar);
      foco.current?.focus?.();
      const i = pilhaDeModais.indexOf(marca);
      if (i >= 0) pilhaDeModais.splice(i, 1);
      // O scroll só volta quando o último fecha.
      if (pilhaDeModais.length === 0) document.body.style.overflow = '';
    };
  }, [aberto]);

  if (!aberto) return null;

  return (
    <div
      className="animar-entrada fixed inset-0 flex items-start justify-center overflow-y-auto
        bg-[rgba(8,9,13,0.55)] p-4 sm:p-8"
      style={{ zIndex: 50 + nivel }}
      onMouseDown={(e) => e.target === e.currentTarget && aoFechar()}
    >
      {/* Sem "dialog", o leitor de tela anuncia uma pilha de divs e continua
          lendo a página de trás como se ela estivesse ao alcance. Com ele, diz
          o nome do modal e trata o resto como fora de cena. */}
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        tabIndex={-1}
        className={`animar-modal my-auto w-full ${largura} rounded-xl border border-slate-300 bg-white shadow-[0_32px_80px_rgba(0,0,0,0.35)]
          focus:outline-none`}
      >
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4">
          <div>
            <h2 id={tituloId} className="font-display text-[1.15rem] font-bold tracking-[-0.01em] text-slate-900">{titulo}</h2>
            {subtitulo ? <div className="mt-1 text-[0.82rem] text-slate-600">{subtitulo}</div> : null}
          </div>
          <button
            onClick={aoFechar}
            className="-mr-1 rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-600"
            aria-label="Fechar"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 4l8 8M12 4l-8 8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function RodapeModal({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-end gap-2 rounded-b-xl border-t border-slate-200
      bg-slate-100 px-6 py-4">
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ outros

export function Vazio({ titulo, descricao, acao }: { titulo: string; descricao?: string; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <p className="font-display text-[1.05rem] font-bold text-slate-900">{titulo}</p>
      {descricao ? <p className="max-w-sm text-[0.82rem] leading-snug text-slate-500">{descricao}</p> : null}
      {acao ? <div className="mt-2">{acao}</div> : null}
    </div>
  );
}

export function Erro({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    // "alert" faz o leitor de tela interromper e ler na hora. Erro que só
    // aparece em vermelho não existe para quem não está olhando ali.
    <div
      role="alert"
      className="rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-[0.82rem] text-red-700"
    >
      {children}
    </div>
  );
}

/**
 * Um aviso que muda sozinho e precisa ser contado.
 *
 * "3 movimentos encontrados", "Gerando 2 de 5" — texto que aparece sem clique
 * e que quem não está olhando para aquele canto nunca saberia. Educado, e não
 * alerta: espera a leitura em curso terminar em vez de atropelar.
 */
export function Anuncio({ children, className = '' }: {
  children: ReactNode; className?: string;
}) {
  return (
    <div aria-live="polite" className={className}>
      {children}
    </div>
  );
}

export function Cartao({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-slate-200 bg-white ${className}`}>
      {children}
    </div>
  );
}

/** Abrir a edição de um lançamento. */
export function BotaoEditar({ aoEditar, titulo }: { aoEditar: () => void; titulo: string }) {
  return (
    <button
      type="button"
      onClick={aoEditar}
      title={titulo}
      aria-label={titulo}
      className="shrink-0 rounded p-1 text-slate-300 transition-colors
        hover:bg-marinho-50 hover:text-marinho-700"
    >
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M11.5 2.5a1.4 1.4 0 0 1 2 2L5 13l-3 1 1-3z" />
      </svg>
    </button>
  );
}

/**
 * Excluir um lançamento. É exclusão suave: o boleto sai da lista e das
 * contagens, mas continua no banco com a trilha de quem o excluiu.
 */
/**
 * Excluir, para quem pode excluir.
 *
 * A trava está aqui, e não em cada tela, porque são cinco lugares que apagam
 * — registro de convênio, boleto de fornecedor, as partes de um lançamento —
 * e cada um checando por conta própria é um que vai ser esquecido. Travando o
 * componente, o próximo nasce travado.
 *
 * Some em vez de ficar desabilitado: botão cinza que não faz nada ensina a
 * clicar em botão cinza.
 */
export function BotaoExcluir({ aoExcluir, titulo }: { aoExcluir: () => void; titulo: string }) {
  if (!useGerencia()) return null;

  return (
    <button
      type="button"
      onClick={aoExcluir}
      title={titulo}
      aria-label={titulo}
      className="-mr-1 shrink-0 rounded p-1 text-slate-300 transition-colors
        hover:bg-red-50 hover:text-red-600"
    >
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round">
        <path d="M2.5 4h11M6.5 4V2.5h3V4M4 4l.6 9a1 1 0 0 0 1 1h4.8a1 1 0 0 0 1-1L12 4M6.5 7v4M9.5 7v4" />
      </svg>
    </button>
  );
}
