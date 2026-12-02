import { useState } from 'react';
import { Regras } from './Regras';
import { Eventos, Importacoes } from './Historico';

type Aba = 'regras' | 'auditoria' | 'importacoes';
const ABAS: [Aba, string][] = [['regras', 'Regras'], ['auditoria', 'Auditoria'], ['importacoes', 'Importações']];

/** O que não é rotina do dia a dia: regras da conciliação, auditoria e arquivos importados. */
export function Configuracoes() {
  const [aba, setAba] = useState<Aba>('regras');
  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-slate-200">
        {ABAS.map(([v, r]) => (
          <button key={v} onClick={() => setAba(v)}
            className={`border-b-2 px-3 pb-2 text-sm font-medium ${aba === v ? 'border-marinho-700 text-marinho-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {r}
          </button>
        ))}
      </div>
      {aba === 'regras' && <Regras />}
      {aba === 'auditoria' && <Eventos />}
      {aba === 'importacoes' && <Importacoes />}
    </div>
  );
}
