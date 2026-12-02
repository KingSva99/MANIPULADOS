/**
 * Banco de teste: Postgres embutido (PGlite) com cópias simplificadas das
 * tabelas compartilhadas da SaaS (organizations, memberships, auth_org_ids,
 * storage) e todas as migrações do módulo aplicadas duas vezes (idempotência).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

export const ORG = 'aaaaaaaa-0000-0000-0000-000000000001';
export const OUTRA = 'bbbbbbbb-0000-0000-0000-000000000002';
export const U = '11111111-1111-1111-1111-111111111111';

/** Usuários de teste: um por papel. */
export const USUARIOS = {
  admin: { id: U, role: 'owner' },
  financeiro: { id: '33333333-3333-3333-3333-333333333333', role: 'financeiro' },
  gerente: { id: '44444444-4444-4444-4444-444444444444', role: 'gerente' },
  vendedor: { id: '55555555-5555-5555-5555-555555555555', role: 'vendedor' },
} as const;

export async function criarBanco(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(`
    create table organizations (id uuid primary key default gen_random_uuid(), nome text);
    create table memberships (user_id uuid, org_id uuid references organizations(id), role text);
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
    create function auth_org_ids() returns setof uuid language sql stable security definer as $$ select org_id from memberships where user_id = auth.uid() $$;
    create role authenticated; create role anon; create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name,'/') $$;
    insert into organizations values ('${ORG}','A'), ('${OUTRA}','B');
    ${Object.values(USUARIOS).map((u) => `insert into memberships values ('${u.id}','${ORG}','${u.role}');`).join('\n')}
    grant usage on schema public, auth, storage to authenticated;`);
  const dir = new URL('../../supabase/migrations/', import.meta.url);
  const migracoes = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const m of migracoes) {
    const sql = readFileSync(new URL(m, dir), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  }
  // Como no Supabase: tabelas e funções liberadas ao papel `authenticated`;
  // a escrita de auditoria continua revogada (a migração revoga; aqui também).
  await db.exec(`grant all on all tables in schema public to authenticated;
    grant execute on all functions in schema public to authenticated;
    revoke execute on function mani_evento(uuid, text, date, text, text, text, text, text, text, jsonb) from authenticated;`);
  await comoUsuario(db, U);
  return db;
}

export async function comoUsuario(db: PGlite, id: string, email = 'teste@exemplo.com') {
  await db.exec(`reset role; select set_config('request.jwt.claims','{"sub":"${id}","email":"${email}"}',false); set role authenticated;`);
}

export const q = async <T>(db: PGlite, sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
