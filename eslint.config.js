// =====================================================
// O que o compilador não vê
// =====================================================
//
// O `tsc --noEmit` já cobre tipo. O que ele não cobre é a classe de erro que
// mais custou caro aqui: dependência errada em hook do React. O `useMemo` da
// conferência declarava `[linhas]` e lia `aConferir` — funcionava por acaso,
// porque as duas mudavam juntas, e era justamente a lista que precisava
// encolher depois de um lote interrompido.
//
// Só regras que apontam defeito. Nada de estilo: aspas, ponto e vírgula e
// largura de linha não quebram fechamento de mês, e discutir isso num
// projeto de uma pessoa é tempo gasto no lugar errado.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', '.wrangler/**', '.tmp-*'] },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,

      // O motivo de este arquivo existir.
      'react-hooks/exhaustive-deps': 'error',
      '@typescript-eslint/no-floating-promises': 'error',

      // `catch (e) { }` engole a falha e a tela mente que deu certo. Já
      // aconteceu com marcação que não gravava: zero linhas é sucesso para o
      // Postgres, e o erro sumia sem ninguém ver.
      'no-empty': ['error', { allowEmptyCatch: false }],

      // Variável não usada o tsc já pega; aqui fica só o que ele deixa passar,
      // e o `_` continua valendo para o argumento que existe por posição.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },

  // Os testes rodam em Node, direto, sem compilar.
  {
    files: ['scripts/**/*.{ts,mjs}', 'tests/**/*.ts'],
    rules: {
      // `process` e companhia vêm do Node, não do navegador.
      'no-undef': 'off',
      // node:test registra os testes; a promessa devolvida é tratada pelo runner.
      '@typescript-eslint/no-floating-promises': 'off',
    },
  },
);
