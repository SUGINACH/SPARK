/**
 * Versioned SQL migrations (ADR-0006). The SQL is the source of truth; src/db/schema.ts mirrors it for
 * typed queries. Never edit an applied migration: add a new one.
 */
export interface Migration {
  id: string;
  sql: string;
}

const m0001 = String.raw`
-- Roles: the application connects as (or switches to) app_user, which has no BYPASSRLS.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end $$;

create or replace function app_current_tenant() returns uuid
  language sql stable as $$ select nullif(current_setting('app.tenant_id', true), '')::uuid $$;

create or replace function app_touch_updated_at() returns trigger
  language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create table tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 200),
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table users (
  id uuid primary key default gen_random_uuid(),
  external_id text not null unique,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);

create table memberships (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  roles text[] not null check (roles <@ array['owner','admin','sales','engineer','viewer']::text[] and cardinality(roles) > 0),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

create table customers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  kind text not null check (kind in ('individual', 'business', 'nonProfit')),
  name text not null check (length(name) between 1 and 200),
  tax_id text,
  phone text,
  email text,
  address text,
  locality text,
  vat_reclaim boolean not null default false,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (tenant_id, id)
);
create index customers_tenant_name on customers (tenant_id, name);
create trigger customers_touch before update on customers for each row execute function app_touch_updated_at();

create table contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  customer_id uuid not null,
  name text not null,
  role text,
  phone text,
  email text,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id) on delete cascade
);
create index contacts_customer on contacts (tenant_id, customer_id);

create table sites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  customer_id uuid not null,
  name text not null,
  address text,
  locality text,
  lat double precision,
  lon double precision,
  roof_area_m2 double precision,
  connection_amps integer,
  existing_kwp double precision not null default 0,
  tariff_plan jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id) on delete cascade
);
create index sites_customer on sites (tenant_id, customer_id);
create trigger sites_touch before update on sites for each row execute function app_touch_updated_at();

create table projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  customer_id uuid not null,
  site_id uuid,
  title text not null,
  stage text not null default 'lead' check (stage in ('lead','survey','analysis','design','proposal','negotiation','won','lost','installation','operation')),
  owner_user_id uuid references users(id),
  expected_value_ils double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, customer_id) references customers (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index projects_tenant_stage on projects (tenant_id, stage, updated_at desc);
create trigger projects_touch before update on projects for each row execute function app_touch_updated_at();

create table activities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('note','call','meeting','task','stageChange')),
  text text not null,
  due_at timestamptz,
  done_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index activities_project on activities (tenant_id, project_id, created_at desc);

-- Append-only audit log (B-03): the application may insert and read, never update or delete.
create table audit_log (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id),
  occurred_at timestamptz not null default now(),
  actor_user_id uuid,
  request_id text,
  action text not null,
  entity text not null,
  entity_id uuid,
  changes jsonb
);
create index audit_log_entity on audit_log (tenant_id, entity, entity_id, occurred_at desc);

-- Row-level security on every tenant-owned table (ADR-0006).
do $$ declare t text; begin
  foreach t in array array['customers','contacts','sites','projects','activities','audit_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant())', t);
  end loop;
end $$;

alter table tenants enable row level security;
create policy tenant_self on tenants using (id = app_current_tenant());
alter table memberships enable row level security;
create policy tenant_members on memberships using (tenant_id = app_current_tenant());
alter table users enable row level security;
create policy tenant_users on users using (
  exists (select 1 from memberships m where m.user_id = users.id and m.tenant_id = app_current_tenant())
);

-- Membership lookup before a tenant context exists (authentication), without exposing other rows.
create or replace function app_resolve_membership(p_external_id text, p_tenant uuid)
  returns table (user_id uuid, roles text[])
  language sql stable security definer set search_path = public as $$
    select u.id, m.roles from users u join memberships m on m.user_id = u.id
    where u.external_id = p_external_id and m.tenant_id = p_tenant
  $$;

revoke all on function app_resolve_membership(text, uuid) from public;
grant usage on schema public to app_user;
grant execute on function app_current_tenant() to app_user;
grant execute on function app_resolve_membership(text, uuid) to app_user;
grant select on tenants, users, memberships to app_user;
grant select, insert, update, delete on customers, contacts, sites, projects, activities to app_user;
grant select, insert on audit_log to app_user;
grant usage on sequence audit_log_id_seq to app_user;
`;

const m0002 = String.raw`
-- Company settings live in tenants.settings (D-14): the application may update that column only.
grant update (settings) on tenants to app_user;

-- Designs (F-08, F-10): immutable; a change is a new design. The result is the engine's full output.
create table designs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  name text not null check (length(name) between 1 and 200),
  input jsonb not null,
  summary jsonb not null,
  result jsonb not null,
  engine_version text not null,
  regulation_version text not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index designs_project on designs (tenant_id, project_id, created_at desc);
alter table designs enable row level security;
alter table designs force row level security;
create policy tenant_isolation on designs using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, delete on designs to app_user;
`;

export const MIGRATIONS: readonly Migration[] = [
  { id: "0001_init", sql: m0001 },
  { id: "0002_designs", sql: m0002 },
];

/** Tables that hold tenant data: each must have RLS enabled, forced, and a tenant policy (checked in tests). */
export const TENANT_TABLES = [
  "customers",
  "contacts",
  "sites",
  "projects",
  "activities",
  "audit_log",
  "designs",
] as const;
