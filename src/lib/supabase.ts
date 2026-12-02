import { createClient, type Session } from '@supabase/supabase-js';

/**
 * Mesmo projeto Supabase da conciliação: o login e as organizações são os
 * mesmos, e quem já usa um sistema entra no outro sem cadastro novo.
 *
 * A chave `anon` é pública por natureza — ela não dá acesso a nada sozinha.
 * Quem protege os dados é a RLS: cada linha carrega um `org_id`, e as policies
 * só deixam ver o que pertence às organizações do usuário autenticado.
 */
// O endereço e a chave vêm do .env (fora do Git): cada pessoa aponta para o
// próprio Supabase. Sem eles, o app avisa em vez de cair no banco de alguém.
const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const CHAVE = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!URL || !CHAVE) {
  throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env (veja .env.example e o README).');
}

export const supabase = createClient(URL, CHAVE, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export interface Organizacao {
  id: string;
  nome: string;
  papel: string;
}

const CHAVE_ORG = 'manipulados:org';

/** A organização escolhida sobrevive ao recarregar a página. */
export const orgSalva = () => localStorage.getItem(CHAVE_ORG);
export const salvarOrg = (id: string) => localStorage.setItem(CHAVE_ORG, id);

let orgAtual: string | null = null;

export function definirOrg(id: string) {
  orgAtual = id;
  salvarOrg(id);
}

/** Toda consulta precisa do org_id: sem ele não há o que ler nem onde gravar. */
export function exigirOrg(): string {
  if (!orgAtual) throw new Error('Nenhuma empresa selecionada.');
  return orgAtual;
}

export const temOrg = () => Boolean(orgAtual);

/** As organizações a que o usuário pertence, com o papel dele em cada uma. */
export async function carregarOrganizacoes(): Promise<Organizacao[]> {
  const buscar = () => supabase.from('memberships').select('role, organizations ( id, nome )');
  let { data, error } = await buscar();

  // Token vencido: renova uma vez e tenta de novo; se não der, volta ao login.
  if (error && /jwt expired/i.test(error.message)) {
    const { error: e2 } = await supabase.auth.refreshSession();
    if (e2) { await supabase.auth.signOut().catch(() => undefined); throw new Error('Sua sessão expirou. Entre de novo.'); }
    ({ data, error } = await buscar());
  }
  if (error) throw new Error(error.message);

  return (data ?? [])
    .map((linha) => {
      const org = linha.organizations as unknown as { id: string; nome: string } | null;
      return org ? { id: org.id, nome: org.nome, papel: String(linha.role) } : null;
    })
    .filter((o): o is Organizacao => o !== null);
}

export async function entrar(email: string, senha: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) throw new Error(traduzirErro(error.message));
}

/**
 * Entrar com a conta Google. O Supabase leva para o Google e traz de volta
 * para a mesma pagina, ja com a sessao pronta.
 */
export async function entrarComGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    // A barra final não é detalhe: window.location.origin vem sem ela, e o
    // padrão "https://.../**" da lista de Redirect URLs precisa do separador
    // para casar. Sem isso o Supabase descarta o endereço e manda para o Site
    // URL — que neste projeto é o de outro sistema.
    options: { redirectTo: window.location.origin + '/' },
  });
  if (error) throw new Error(traduzirErro(error.message));
}

export async function sair() {
  orgAtual = null;
  localStorage.removeItem(CHAVE_ORG);
  await supabase.auth.signOut();
}

export function aoMudarSessao(callback: (sessao: Session | null) => void) {
  // O `catch` não é formalidade. Sem ele, uma falha ao buscar a sessão —
  // rede caída no primeiro segundo, armazenamento bloqueado — deixava o
  // retorno de chamada sem nunca ser chamado, e o aplicativo parava em
  // "Carregando…" para sempre. Sem sessão é o estado seguro: cai no login.
  supabase.auth.getSession()
    .then(async ({ data }) => {
      // Sessão vencida (aba parada por horas): renova antes de usar. Sem isso a
      // primeira consulta voltava "JWT expired" e a tela travava na mensagem.
      const s = data.session;
      const vencida = s?.expires_at !== undefined && s.expires_at * 1000 < Date.now() + 30_000;
      if (s && vencida) {
        const { data: novo, error } = await supabase.auth.refreshSession();
        if (error || !novo.session) { await supabase.auth.signOut().catch(() => undefined); return callback(null); }
        return callback(novo.session);
      }
      callback(s);
    })
    .catch(() => callback(null));
  const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => callback(sessao));
  return () => data.subscription.unsubscribe();
}

/** O Supabase responde em inglês; o operador não tem que lidar com isso. */
function traduzirErro(mensagem: string) {
  const mapa: Record<string, string> = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme o e-mail antes de entrar. Verifique a caixa de entrada.',
    'User already registered': 'Já existe uma conta com este e-mail.',
    'Password should be at least 6 characters': 'A senha precisa de pelo menos 6 caracteres.',
    'Unable to validate email address: invalid format': 'E-mail inválido.',
    'Unsupported provider: provider is not enabled':
      'O acesso pelo Google ainda não foi habilitado no Supabase.',
  };
  return mapa[mensagem] ?? mensagem;
}
