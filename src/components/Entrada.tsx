import { IconeMarca } from './Icones';
import { useEffect, useState } from 'react';
import { Botao, Cartao, Entrada as Campo, Erro, Secao, TituloCartao } from './ui';
import {
  carregarOrganizacoes, entrar, entrarComGoogle, type Organizacao,
} from '../lib/supabase';

/** Tela de login. É o mesmo cadastro da conciliação — quem já usa lá, entra aqui. */
export function Login() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setAviso('');
    setOcupado(true);
    try {
      await entrar(email, senha);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function comGoogle() {
    setErro('');
    setAviso('');
    setOcupado(true);
    try {
      await entrarComGoogle();
    } catch (e) {
      setErro((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <Cartao className="w-full max-w-sm p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <span className="flex text-marinho-700"><IconeMarca /></span>
          <h1 className="font-display text-[1.05rem] font-bold tracking-[-0.02em] text-slate-900">Conciliação de Manipulados</h1>
        </div>

        <Botao
          type="button"
          variante="secundario"
          tamanho="grande"
          onClick={comGoogle}
          disabled={ocupado}
          className="w-full"
        >
          <LogoGoogle />
          Entrar com o Google
        </Botao>

        <div className="my-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-xs text-slate-400">ou com e-mail</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        <form onSubmit={enviar} className="space-y-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">E-mail</span>
            <Campo
              type="email"
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">Senha</span>
            <Campo
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
          </label>

          <Erro>{erro}</Erro>
          {aviso && !erro && (
            <p className="rounded-lg bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 ring-1 ring-emerald-100">
              {aviso}
            </p>
          )}

          <Botao
            type="submit"
            variante="primario"
            tamanho="grande"
            disabled={ocupado || !email || !senha}
            className="w-full"
          >
            {ocupado ? 'Aguarde…' : 'Entrar'}
          </Botao>
        </form>

        {/* ------------------------------------------------------------
            Não há "criar conta" aqui, de propósito.

            Isto é ferramenta interna: quem entra é quem já trabalha no
            financeiro. Uma porta de cadastro aberta na internet só servia
            para estranho criar conta — ela não dá acesso a dado nenhum,
            porque sem vínculo com a empresa o banco devolve vazio, mas gasta
            a cota de contas e de e-mails do projeto.

            O acesso novo se dá por convite ou pelo Google, pela mesma conta
            da conciliação.
        ------------------------------------------------------------- */}
        <p className="mt-4 text-center text-xs text-slate-400">
          Acesso novo? Peça ao financeiro — é a mesma conta da conciliação.
        </p>
      </Cartao>
    </div>
  );
}

/** O "G" oficial do Google, nas quatro cores da marca. */
function LogoGoogle() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

/**
 * Quem pertence a mais de uma empresa escolhe qual vai usar. Com uma só,
 * a tela nem aparece.
 */
export function EscolherEmpresa({ aoEscolher }: { aoEscolher: (org: Organizacao) => void }) {
  const [organizacoes, setOrganizacoes] = useState<Organizacao[] | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    carregarOrganizacoes()
      .then(setOrganizacoes)
      .catch((e) => setErro((e as Error).message));
  }, []);

  if (erro) {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <Cartao className="w-full max-w-md p-6">
          <Erro>{erro}</Erro>
        </Cartao>
      </div>
    );
  }

  if (!organizacoes) {
    return <div className="grid min-h-screen place-items-center text-sm text-slate-400">Carregando…</div>;
  }

  if (organizacoes.length === 0) {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <Cartao className="w-full max-w-md p-6">
          <TituloCartao
            titulo="Sua conta não está em nenhuma empresa"
            descricao="Peça a quem administra a empresa para convidar este e-mail. É o mesmo
              cadastro de organizações da conciliação de cartão."
          />
        </Cartao>
      </div>
    );
  }

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <Cartao className="w-full max-w-md p-6">
        <Secao className="mb-3">Escolha a empresa</Secao>
        <div className="space-y-2">
          {organizacoes.map((org) => (
            <button
              key={org.id}
              onClick={() => aoEscolher(org)}
              className="flex w-full items-center justify-between rounded-lg px-4 py-3 text-left
                ring-1 ring-slate-200 transition-colors hover:bg-marinho-50 hover:ring-marinho-300"
            >
              <span className="font-medium text-slate-800">{org.nome}</span>
              <span className="text-xs text-slate-400">{org.papel}</span>
            </button>
          ))}
        </div>
      </Cartao>
    </div>
  );
}
