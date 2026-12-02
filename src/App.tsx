import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Botao } from './components/ui';
import { IconeConfig, IconeFechamento, IconeImportar, IconeLua, IconeMarca, IconePainel, IconePendencias, IconeRelatorios, IconeSair, IconeSol, IconeVendas } from './components/Icones';
import type { ReactNode } from 'react';
import { Limite } from './components/Limite';
import { ProvedorDePapel } from './components/Permissao';
import { ProvedorPapelModulo } from './components/Papel';
import { Login, EscolherEmpresa } from './components/Entrada';
import { Painel } from './pages/Painel';
import { Importar } from './pages/Importar';
import { Conciliacao } from './pages/Conciliacao';
import { Pendencias } from './pages/Pendencias';
import { Configuracoes } from './pages/Configuracoes';
import { Fechamento } from './pages/Fechamento';
import { Relatorios } from './pages/Relatorios';
import { aoMudarSessao, carregarOrganizacoes, definirOrg, orgSalva, sair, type Organizacao } from './lib/supabase';
import { papelAtual } from './lib/manipulados/gestao/api';
import { ROTULO_PAPEL, type Papel } from './lib/manipulados/gestao/pendencias';
import { competenciaPadrao } from './lib/format';
import type { Status } from './lib/manipulados/conciliacao/tipos';

export type Aba = 'painel' | 'importar' | 'vendas' | 'pendencias' | 'fechamento' | 'relatorios' | 'configuracoes';
export type Filtro = { status?: Status | ''; categoria?: string; comAviso?: boolean; justificadas?: boolean };
export type Navegar = (aba: Aba, filtro?: Filtro) => void;

/** O fluxo do mês, na ordem em que acontece; configuração à parte. */
const PRINCIPAIS: { valor: Aba; rotulo: string; icone: ReactNode }[] = [
  { valor: 'painel', rotulo: 'Painel', icone: <IconePainel /> },
  { valor: 'importar', rotulo: 'Importar', icone: <IconeImportar /> },
  { valor: 'vendas', rotulo: 'Vendas', icone: <IconeVendas /> },
  { valor: 'pendencias', rotulo: 'Pendências', icone: <IconePendencias /> },
  { valor: 'fechamento', rotulo: 'Fechamento', icone: <IconeFechamento /> },
  { valor: 'relatorios', rotulo: 'Relatórios', icone: <IconeRelatorios /> },
];
const SECUNDARIAS: { valor: Aba; rotulo: string; icone: ReactNode }[] = [
  { valor: 'configuracoes', rotulo: 'Configurações', icone: <IconeConfig /> },
];

type Tema = 'light' | 'dark';
const temaInicial = (): Tema => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

export default function App() {
  const [sessao, setSessao] = useState<Session | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [org, setOrg] = useState<Organizacao | null>(null);
  const [papel, setPapel] = useState<Papel>('NENHUM');
  const [aba, setAba] = useState<Aba>('painel');
  const [filtro, setFiltro] = useState<Filtro>({});
  const [competencia, setCompetencia] = useState(competenciaPadrao());
  const [tema, setTema] = useState<Tema>(temaInicial);

  function alternarTema() {
    const novo: Tema = tema === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', novo);
    try { localStorage.setItem('manipulados:tema', novo); } catch { /* sem armazenamento: vale só nesta aba */ }
    setTema(novo);
  }

  useEffect(() => aoMudarSessao((s) => { setSessao(s); setCarregando(false); }), []);

  useEffect(() => {
    if (!sessao) { setOrg(null); return; }
    carregarOrganizacoes().then((lista) => {
      const salva = lista.find((o) => o.id === orgSalva());
      const escolhida = salva ?? (lista.length === 1 ? lista[0] : null);
      if (escolhida) { definirOrg(escolhida.id); setOrg(escolhida); }
    }).catch((e: unknown) => console.error('Falha ao carregar empresas', e));
  }, [sessao]);

  // O papel vem do banco (mani_papel), a mesma regra que as funções usam para autorizar.
  useEffect(() => {
    if (!org) return;
    papelAtual().then((p) => setPapel(p as Papel)).catch(() => setPapel('NENHUM'));
  }, [org]);

  const navegar: Navegar = (a, f = {}) => { setFiltro(f); setAba(a); };

  if (carregando) return <div className="grid min-h-screen place-items-center text-sm text-slate-400">Carregando…</div>;
  if (!sessao) return <Login />;
  if (!org) return <EscolherEmpresa aoEscolher={(e) => { definirOrg(e.id); setOrg(e); }} />;

  // Aba do Ledger: grupo segmentado, a ativa em "cartão" branco com o azul-tinta.
  const botao = (item: { valor: Aba; rotulo: string; icone: ReactNode }) => (
    <button key={item.valor} onClick={() => navegar(item.valor)} aria-current={aba === item.valor ? 'page' : undefined}
      className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-[0.8rem] leading-[normal] font-semibold transition-all duration-100
        focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marinho-700
        ${aba === item.valor ? 'bg-white text-marinho-700 shadow-[0_1px_2px_rgba(15,24,38,0.08)] [&_svg]:opacity-100'
          : 'text-slate-600 hover:bg-white hover:text-slate-900 [&_svg]:opacity-75'}`}>
      {item.icone}{item.rotulo}
    </button>
  );
  const props = { competencia, aoMudarCompetencia: setCompetencia };

  return (
    <div className="min-h-screen">
      {/* Cabeçalho do Ledger: barra de 52px, marca à esquerda, abas em grupo, status à direita. */}
      <header className="sticky top-0 z-40 flex h-[52px] items-center gap-5 border-b border-slate-200 bg-white px-6">
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="flex text-marinho-700"><IconeMarca /></span>
          <h1 className="font-display text-[0.95rem] font-[650] tracking-[-0.02em] whitespace-nowrap text-slate-900">Conciliação de Manipulados</h1>
        </div>
        <nav aria-label="Seções do módulo" className="flex shrink-0 items-center gap-0.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-100 p-[3px]">
          {PRINCIPAIS.map((i) => botao(i))}
        </nav>
        <nav aria-label="Configurações" className="flex shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-[3px]">
          {SECUNDARIAS.map((i) => botao(i))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-3">
          <span title={`${org.nome} · papel definido pelo vínculo com a empresa`}
            className="flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[0.72rem] font-semibold text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />{ROTULO_PAPEL[papel]}
          </span>
          <button onClick={alternarTema} title="Alternar tema"
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[0.75rem] font-medium text-slate-600 transition-all hover:border-marinho-700 hover:text-marinho-700">
            {tema === 'dark' ? <IconeSol /> : <IconeLua />}{tema === 'dark' ? 'Light' : 'Dark'}
          </button>
          <Botao variante="fantasma" tamanho="pequeno" onClick={() => void sair()} title={sessao.user.email ?? ''}><IconeSair />Sair</Botao>
        </div>
      </header>

      <main className="px-8 py-7">
        <ProvedorDePapel papel={org.papel}>
          <ProvedorPapelModulo papel={papel}>
            <Limite key={`${aba}-${JSON.stringify(filtro)}`} onde={[...PRINCIPAIS, ...SECUNDARIAS].find((a) => a.valor === aba)?.rotulo ?? aba}>
              {aba === 'painel' && <Painel {...props} navegar={navegar} />}
              {aba === 'vendas' && <Conciliacao {...props} filtroInicial={{ status: filtro.status, comAviso: filtro.comAviso, justificadas: filtro.justificadas }} />}
              {aba === 'pendencias' && <Pendencias {...props} filtroInicial={{ categoria: filtro.categoria }} />}
              {aba === 'fechamento' && <Fechamento {...props} />}
              {aba === 'relatorios' && <Relatorios {...props} />}
              {aba === 'importar' && <Importar {...props} />}
              {aba === 'configuracoes' && <Configuracoes />}
            </Limite>
          </ProvedorPapelModulo>
        </ProvedorDePapel>
      </main>
    </div>
  );
}
