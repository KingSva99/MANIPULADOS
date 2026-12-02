-- =====================================================================
-- BASE PARA DESENVOLVIMENTO (Supabase próprio, vazio)
--
-- Em produção, o módulo usa tabelas que já existem no Supabase da
-- conciliação de cartões: organizations, memberships e auth_org_ids().
-- Num Supabase novo, para desenvolver, rode ESTE arquivo primeiro e depois
-- as migrações 0001 → 0004, em ordem.
--
-- NÃO rode isto no Supabase de produção.
-- =====================================================================

create table if not exists organizations (
  id   uuid primary key default gen_random_uuid(),
  nome text not null
);

create table if not exists memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  org_id  uuid not null references organizations(id) on delete cascade,
  role    text not null default 'owner',
  primary key (user_id, org_id)
);

create or replace function auth_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select org_id from memberships where user_id = auth.uid();
$$;

alter table organizations enable row level security;
alter table memberships enable row level security;
drop policy if exists "organizations: leitura" on organizations;
create policy "organizations: leitura" on organizations for select using (id in (select auth_org_ids()));
drop policy if exists "memberships: leitura" on memberships;
create policy "memberships: leitura" on memberships for select using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- Depois de entrar no app pela primeira vez (Google ou e-mail), crie uma
-- empresa de teste e se vincule como owner. Troque o e-mail abaixo:
--
-- insert into organizations (nome) values ('Empresa de teste') returning id;
-- insert into memberships (user_id, org_id, role)
-- select u.id, o.id, 'owner' from auth.users u, organizations o
--  where u.email = 'seu-email@exemplo.com' and o.nome = 'Empresa de teste';
-- ---------------------------------------------------------------------
