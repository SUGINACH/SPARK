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

const m0003 = String.raw`
-- Proposals (Q-01..Q-10). A version freezes everything the customer sees: the snapshot of the data, the
-- rendered document and its SHA-256. Signing is recorded in an append-only event log.
create table proposals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  number text not null,
  current_version_id uuid,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index proposals_project on proposals (tenant_id, project_id, created_at desc);
create trigger proposals_touch before update on proposals for each row execute function app_touch_updated_at();

create table proposal_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  proposal_id uuid not null,
  version integer not null check (version >= 1),
  design_id uuid not null,
  template_id text not null,
  input jsonb not null,
  snapshot jsonb not null,
  html text not null,
  html_sha256 text not null check (html_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft' check (status in ('draft','pendingApproval','approved','sent','viewed','signed','declined','superseded')),
  valid_until date not null,
  approved_by uuid references users(id),
  approved_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (proposal_id, version),
  foreign key (tenant_id, proposal_id) references proposals (tenant_id, id) on delete cascade,
  -- a design that a proposal was made from cannot be deleted
  foreign key (tenant_id, design_id) references designs (tenant_id, id)
);
create index proposal_versions_proposal on proposal_versions (tenant_id, proposal_id, version desc);

-- Share links: only a hash of the token is stored; the token itself is shown once.
create table proposal_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  proposal_id uuid not null,
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, proposal_id) references proposals (tenant_id, id) on delete cascade
);

-- Evidence log (Q-08): append-only for the application.
create table proposal_events (
  id bigserial primary key,
  tenant_id uuid not null,
  proposal_id uuid not null,
  version_id uuid,
  kind text not null check (kind in ('created','versionCreated','submitted','approved','linkCreated','linkRevoked','viewed','signed','declined')),
  occurred_at timestamptz not null default now(),
  actor_user_id uuid,
  ip text,
  user_agent text,
  document_sha256 text,
  details jsonb,
  foreign key (tenant_id, proposal_id) references proposals (tenant_id, id) on delete cascade
);
create index proposal_events_proposal on proposal_events (tenant_id, proposal_id, occurred_at);

do $$ declare t text; begin
  foreach t in array array['proposals','proposal_versions','proposal_links','proposal_events'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant())', t);
  end loop;
end $$;

-- A portal visitor has a token, not a company: resolve an active link without exposing anything else.
create or replace function app_resolve_portal_link(p_token_sha256 text)
  returns table (tenant_id uuid, proposal_id uuid, link_id uuid)
  language sql stable security definer set search_path = public as $$
    select l.tenant_id, l.proposal_id, l.id from proposal_links l
    where l.token_sha256 = p_token_sha256 and l.revoked_at is null and l.expires_at > now()
  $$;
revoke all on function app_resolve_portal_link(text) from public;
grant execute on function app_resolve_portal_link(text) to app_user;

grant select, insert, update on proposals, proposal_versions, proposal_links to app_user;
grant select, insert on proposal_events to app_user;
grant usage on sequence proposal_events_id_seq to app_user;
`;

const m0004 = String.raw`
-- Meter files saved on a project (F-05): the hourly series (kWh, null = no reading) feeds designs.
create table load_profiles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  name text not null check (length(name) between 1 and 200),
  start_hour integer not null,
  hourly jsonb not null,
  total_kwh double precision not null,
  coverage double precision not null check (coverage between 0 and 1),
  from_date date not null,
  to_date date not null,
  quality jsonb not null,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index load_profiles_project on load_profiles (tenant_id, project_id, created_at desc);
alter table load_profiles enable row level security;
alter table load_profiles force row level security;
create policy tenant_isolation on load_profiles using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, delete on load_profiles to app_user;
`;

const m0005 = String.raw`
-- The portal lookup must work when the application connects as a role that does not own the tables: with
-- FORCE ROW LEVEL SECURITY even the owner is filtered, so a SECURITY DEFINER function owned by the
-- migration role found nothing on PostgreSQL (it worked only where migrations ran as a superuser). Instead,
-- a policy lets a session see exactly the link whose token hash it presents, and nothing else.
create policy portal_lookup on proposal_links for select
  using (token_sha256 = nullif(current_setting('app.portal_token', true), ''));

drop function app_resolve_portal_link(text);
create function app_resolve_portal_link(p_token_sha256 text)
  returns table (tenant_id uuid, proposal_id uuid, link_id uuid)
  language plpgsql volatile security invoker set search_path = public as $$
begin
  perform set_config('app.portal_token', p_token_sha256, true);
  return query
    select l.tenant_id, l.proposal_id, l.id from proposal_links l
    where l.token_sha256 = p_token_sha256 and l.revoked_at is null and l.expires_at > now();
end
$$;
revoke all on function app_resolve_portal_link(text) from public;
grant execute on function app_resolve_portal_link(text) to app_user;
`;

const m0006 = String.raw`
-- Team management (IAM-06): invitations by link, immediate deactivation, hand-over of a member's work.
alter table memberships add column disabled_at timestamptz;
alter table memberships add column disabled_by uuid references users(id);
grant update (roles, disabled_at, disabled_by) on memberships to app_user;

-- A deactivated member is refused from the next request on, whatever tokens they still hold.
create or replace function app_resolve_membership(p_external_id text, p_tenant uuid)
  returns table (user_id uuid, roles text[])
  language sql stable security definer set search_path = public as $$
    select u.id, m.roles from users u join memberships m on m.user_id = u.id
    where u.external_id = p_external_id and m.tenant_id = p_tenant and m.disabled_at is null
  $$;

-- The companies a signed-in identity can work in (IAM-04), before a company is chosen.
create function app_identity_companies(p_external_id text)
  returns table (tenant_id uuid, name text, roles text[])
  language sql stable security definer set search_path = public as $$
    select t.id, t.name, m.roles from users u
      join memberships m on m.user_id = u.id and m.disabled_at is null
      join tenants t on t.id = m.tenant_id
    where u.external_id = p_external_id
    order by t.name
  $$;
revoke all on function app_identity_companies(text) from public;
grant execute on function app_identity_companies(text) to app_user;

-- An invitation is a link with a 256-bit token, kept only as its SHA-256; it names the email it is for.
create table invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) between 3 and 320),
  roles text[] not null check (roles <@ array['owner','admin','sales','engineer','viewer']::text[] and cardinality(roles) > 0),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  invited_by uuid references users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by uuid references users(id),
  revoked_at timestamptz,
  unique (tenant_id, id)
);
create index invitations_tenant on invitations (tenant_id, created_at desc);
alter table invitations enable row level security;
alter table invitations force row level security;
create policy tenant_isolation on invitations using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
-- Before joining, a session sees exactly the invitation whose token hash it presents, and nothing else.
create policy invitation_lookup on invitations for select
  using (token_sha256 = nullif(current_setting('app.invitation_token', true), ''));
grant select, insert on invitations to app_user;
grant update (revoked_at) on invitations to app_user;

-- What an invitation offers, for the page that asks the person to join.
create function app_preview_invitation(p_token_sha256 text)
  returns table (status text, company text, email text, roles text[], expires_at timestamptz)
  language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  inv invitations%rowtype;
begin
  perform set_config('app.invitation_token', p_token_sha256, true);
  select * into inv from invitations i where i.token_sha256 = p_token_sha256;
  if not found then
    return query select 'not_found'::text, null::text, null::text, null::text[], null::timestamptz;
    return;
  end if;
  return query
    select case
             when inv.revoked_at is not null then 'revoked'
             when inv.accepted_at is not null then 'used'
             when inv.expires_at <= now() then 'expired'
             else 'open'
           end,
           t.name, inv.email, inv.roles, inv.expires_at
    from tenants t where t.id = inv.tenant_id;
end
$$;
revoke all on function app_preview_invitation(text) from public;
grant execute on function app_preview_invitation(text) to app_user;

-- Joining: the identity's verified email must be the invited one. Creates the user on first sign-in,
-- restores a deactivated membership with the invited roles, and records the acceptance in the audit log.
create function app_accept_invitation(p_token_sha256 text, p_external_id text, p_email text, p_name text)
  returns table (status text, tenant_id uuid, company text, user_id uuid, roles text[])
  language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  inv invitations%rowtype;
  uid uuid;
  member memberships%rowtype;
  company_name text;
begin
  perform set_config('app.invitation_token', p_token_sha256, true);
  select * into inv from invitations i where i.token_sha256 = p_token_sha256;
  if not found then
    return query select 'not_found'::text, null::uuid, null::text, null::uuid, null::text[];
    return;
  end if;
  select t.name into company_name from tenants t where t.id = inv.tenant_id;
  if inv.revoked_at is not null or inv.accepted_at is not null or inv.expires_at <= now()
     or p_email is null or lower(p_email) <> inv.email then
    return query select case
        when inv.revoked_at is not null then 'revoked'
        when inv.accepted_at is not null then 'used'
        when inv.expires_at <= now() then 'expired'
        else 'email_mismatch'
      end, inv.tenant_id, company_name, null::uuid, null::text[];
    return;
  end if;
  -- from here on the company's own row-level policies apply to what is written
  perform set_config('app.tenant_id', inv.tenant_id::text, true);
  select u.id into uid from users u where u.external_id = p_external_id;
  if uid is null then
    insert into users (external_id, email, display_name)
      values (p_external_id, inv.email, nullif(btrim(p_name), '')) returning id into uid;
  end if;
  select * into member from memberships m where m.tenant_id = inv.tenant_id and m.user_id = uid;
  if found and member.disabled_at is null then
    return query select 'already_member'::text, inv.tenant_id, company_name, uid, member.roles;
    return;
  end if;
  if found then
    update memberships m set roles = inv.roles, disabled_at = null, disabled_by = null
      where m.tenant_id = inv.tenant_id and m.user_id = uid;
  else
    insert into memberships (tenant_id, user_id, roles) values (inv.tenant_id, uid, inv.roles);
  end if;
  update invitations i set accepted_at = now(), accepted_by = uid where i.id = inv.id;
  insert into audit_log (tenant_id, actor_user_id, action, entity, entity_id, changes)
    values (inv.tenant_id, uid, 'accept', 'invitation', inv.id,
      jsonb_build_object('email', jsonb_build_object('from', null, 'to', inv.email),
                         'roles', jsonb_build_object('from', null, 'to', to_jsonb(inv.roles))));
  return query select 'accepted'::text, inv.tenant_id, company_name, uid, inv.roles;
end
$$;
revoke all on function app_accept_invitation(text, text, text, text) from public;
grant execute on function app_accept_invitation(text, text, text, text) to app_user;
`;

const m0007 = String.raw`
-- Catalog and price lists (CAT): each company's own items, their specs checked by the server against the
-- item's category, and dated price-list versions (shekels before VAT).
create table catalog_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  category text not null check (category in ('panel','inverter','battery','mounting','installation','protection','addon','service')),
  manufacturer text not null check (length(manufacturer) between 1 and 120),
  model text not null check (length(model) between 1 and 160),
  sku text,
  unit text not null default 'unit',
  capex_group text not null check (capex_group in ('pv','storage','other')),
  specs jsonb not null default '{}',
  rules jsonb not null default '{}',
  active boolean not null default true,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create unique index catalog_items_model on catalog_items (tenant_id, category, lower(manufacturer), lower(model));
create unique index catalog_items_sku on catalog_items (tenant_id, lower(sku)) where sku is not null and sku <> '';
create index catalog_items_list on catalog_items (tenant_id, category, active);

create table price_lists (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null check (length(name) between 1 and 120),
  valid_from date not null,
  currency text not null default 'ILS' check (currency = 'ILS'),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, valid_from)
);

create table prices (
  tenant_id uuid not null,
  price_list_id uuid not null,
  item_id uuid not null,
  sale_ils double precision not null check (sale_ils >= 0),
  cost_ils double precision check (cost_ils >= 0),
  supplier text,
  updated_at timestamptz not null default now(),
  primary key (price_list_id, item_id),
  foreign key (tenant_id, price_list_id) references price_lists (tenant_id, id) on delete cascade,
  foreign key (tenant_id, item_id) references catalog_items (tenant_id, id) on delete cascade
);
create index prices_item on prices (tenant_id, item_id);

do $$
declare t text;
begin
  foreach t in array array['catalog_items', 'price_lists', 'prices'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant())', t);
  end loop;
end $$;
grant select, insert, update on catalog_items, price_lists to app_user;
grant select, insert, update, delete on prices to app_user;
`;

/** A design's bill of quantities, priced when the design was made (DES-02). */
const m0008 = String.raw`
alter table designs add column bom jsonb;
`;

/** Background jobs (B-07): long engine runs such as sizing, run by worker threads, with progress. */
const m0009 = String.raw`
create table jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid,
  kind text not null check (kind in ('sizing')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  progress real not null default 0 check (progress between 0 and 1),
  input jsonb not null,
  result jsonb,
  error jsonb,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index jobs_project on jobs (tenant_id, project_id, created_at desc);
create index jobs_open on jobs (tenant_id, created_at) where status in ('queued', 'running');
alter table jobs enable row level security;
alter table jobs force row level security;
create policy tenant_isolation on jobs using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update on jobs to app_user;
`;

/** The company's own proposal templates (Q-03); the built-in ones live in code. */
const m0010 = String.raw`
create table proposal_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  template jsonb not null,
  archived_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id)
);
create index proposal_templates_tenant on proposal_templates (tenant_id, name) where archived_at is null;
alter table proposal_templates enable row level security;
alter table proposal_templates force row level security;
create policy tenant_isolation on proposal_templates using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update on proposal_templates to app_user;
`;

// H-04 privacy: erasure on a customer's request, and the retention sweep
const m0011 = String.raw`
alter table customers add column erased_at timestamptz;

-- The one path that may remove what the application can only append (proposal events) or never deletes
-- (proposal versions). Scoped to the tenant of the transaction, like every policy. A version the customer
-- signed stays, with its evidence, as a record the company must keep; every other trace of the customer
-- goes or is blanked. Returns what was done, or null when the customer is not this tenant's.
create or replace function app_erase_customer(p_customer uuid) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := app_current_tenant();
  v_projects uuid[];
  v_proposals uuid[];
  n_profiles int; n_activities int; n_contacts int; n_links int; n_versions int; n_proposals int; n_kept int;
begin
  if v_tenant is null then raise exception 'app_erase_customer: no tenant'; end if;
  if not exists (select 1 from customers where id = p_customer and tenant_id = v_tenant) then return null; end if;
  select coalesce(array_agg(id), '{}') into v_projects
    from projects where tenant_id = v_tenant and customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_proposals
    from proposals where tenant_id = v_tenant and project_id = any(v_projects);

  delete from load_profiles where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_profiles = row_count;
  delete from activities where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_activities = row_count;
  delete from contacts where tenant_id = v_tenant and customer_id = p_customer;
  get diagnostics n_contacts = row_count;
  delete from proposal_links where tenant_id = v_tenant and proposal_id = any(v_proposals);
  get diagnostics n_links = row_count;

  delete from proposal_events e where e.tenant_id = v_tenant and e.proposal_id = any(v_proposals)
    and (e.version_id is null or e.version_id not in
      (select id from proposal_versions where tenant_id = v_tenant and status = 'signed'));
  update proposals set current_version_id = null where tenant_id = v_tenant and id = any(v_proposals);
  delete from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals) and status <> 'signed';
  get diagnostics n_versions = row_count;
  select count(*) into n_kept from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals);
  update proposals p set current_version_id = (
      select v.id from proposal_versions v where v.proposal_id = p.id order by v.version desc limit 1)
    where p.tenant_id = v_tenant and p.id = any(v_proposals);
  delete from proposals where tenant_id = v_tenant and id = any(v_proposals) and current_version_id is null;
  get diagnostics n_proposals = row_count;

  update sites set name = '-', address = null, locality = null, lat = null, lon = null
    where tenant_id = v_tenant and customer_id = p_customer;
  update projects set title = '-' where tenant_id = v_tenant and customer_id = p_customer;
  update customers set name = '-', tax_id = null, phone = null, email = null, address = null, locality = null,
      notes = null, erased_at = now(), deleted_at = coalesce(deleted_at, now())
    where tenant_id = v_tenant and id = p_customer;

  return jsonb_build_object('loadProfiles', n_profiles, 'activities', n_activities, 'contacts', n_contacts,
    'links', n_links, 'versionsRemoved', n_versions, 'proposalsRemoved', n_proposals, 'signedKept', n_kept);
end $$;
revoke all on function app_erase_customer(uuid) from public;
grant execute on function app_erase_customer(uuid) to app_user;

-- Companies that keep meter data for a limited time: the sweep visits only them.
create or replace function app_retention_tenants() returns setof uuid
  language sql stable security definer set search_path = public as $$
  select id from tenants where (settings #>> '{company,privacy,loadProfileMonths}') is not null
$$;
revoke all on function app_retention_tenants() from public;
grant execute on function app_retention_tenants() to app_user;
`;

// B-10 outgoing email: a transactional outbox, delivered in the background with retries
const m0012 = String.raw`
create table email_outbox (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  kind text not null,
  to_address text not null,
  reply_to text,
  subject text not null,
  html text not null,
  text_body text not null,
  status text not null default 'queued',
  attempts int not null default 0,
  last_error text,
  next_attempt_at timestamptz not null default now(),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index email_outbox_due on email_outbox (status, next_attempt_at);
create index email_outbox_tenant on email_outbox (tenant_id, created_at desc);
alter table email_outbox enable row level security;
alter table email_outbox force row level security;
create policy tenant_isolation on email_outbox using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert on email_outbox to app_user;

-- The sender works across companies: it takes due messages (each by one sender only) and reports back.
create or replace function app_outbox_claim(p_limit int) returns setof email_outbox
  language sql security definer set search_path = public as $$
  update email_outbox set status = 'sending', attempts = attempts + 1
  where id in (
    select id from email_outbox where status = 'queued' and next_attempt_at <= now()
    order by next_attempt_at limit p_limit for update skip locked)
  returning *
$$;
create or replace function app_outbox_done(p_id uuid, p_error text, p_max_attempts int) returns void
  language sql security definer set search_path = public as $$
  update email_outbox set
    status = case when p_error is null then 'sent' when attempts >= p_max_attempts then 'failed' else 'queued' end,
    sent_at = case when p_error is null then now() else sent_at end,
    last_error = p_error,
    next_attempt_at = now() + make_interval(mins => attempts * attempts)
  where id = p_id
$$;
revoke all on function app_outbox_claim(int) from public;
revoke all on function app_outbox_done(uuid, text, int) from public;
grant execute on function app_outbox_claim(int) to app_user;
grant execute on function app_outbox_done(uuid, text, int) to app_user;

-- With FORCE ROW LEVEL SECURITY the table owner is filtered too, so the two functions above (owned by the
-- migration role) found nothing on PostgreSQL. This policy lets that role, and only it, reach every company's
-- outbox; the server's role still sees its own company's messages only, and only through these functions
-- does the sender work across companies.
create policy outbox_sender on email_outbox to current_user using (true) with check (true);
`;

// DAT-05, DAT-06, E-07: consumption estimates on a project (a consumer inventory, or bills)
const m0013 = String.raw`
create table load_estimates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  name text not null check (length(name) between 1 and 200),
  kind text not null check (kind in ('inventory', 'bills')),
  data jsonb not null,
  origin text not null default 'staff' check (origin in ('staff', 'portal')),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index load_estimates_project on load_estimates (tenant_id, project_id, created_at);
alter table load_estimates enable row level security;
alter table load_estimates force row level security;
create policy tenant_isolation on load_estimates using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on load_estimates to app_user;

-- Erasing a customer (H-04) removes the project's estimates with its meter files: both count as meter data.
create or replace function app_erase_customer(p_customer uuid) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := app_current_tenant();
  v_projects uuid[];
  v_proposals uuid[];
  n_profiles int; n_estimates int; n_activities int; n_contacts int; n_links int; n_versions int; n_proposals int; n_kept int;
begin
  if v_tenant is null then raise exception 'app_erase_customer: no tenant'; end if;
  if not exists (select 1 from customers where id = p_customer and tenant_id = v_tenant) then return null; end if;
  select coalesce(array_agg(id), '{}') into v_projects
    from projects where tenant_id = v_tenant and customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_proposals
    from proposals where tenant_id = v_tenant and project_id = any(v_projects);

  delete from load_profiles where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_profiles = row_count;
  delete from load_estimates where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_estimates = row_count;
  n_profiles := n_profiles + n_estimates;
  delete from activities where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_activities = row_count;
  delete from contacts where tenant_id = v_tenant and customer_id = p_customer;
  get diagnostics n_contacts = row_count;
  delete from proposal_links where tenant_id = v_tenant and proposal_id = any(v_proposals);
  get diagnostics n_links = row_count;

  delete from proposal_events e where e.tenant_id = v_tenant and e.proposal_id = any(v_proposals)
    and (e.version_id is null or e.version_id not in
      (select id from proposal_versions where tenant_id = v_tenant and status = 'signed'));
  update proposals set current_version_id = null where tenant_id = v_tenant and id = any(v_proposals);
  delete from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals) and status <> 'signed';
  get diagnostics n_versions = row_count;
  select count(*) into n_kept from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals);
  update proposals p set current_version_id = (
      select v.id from proposal_versions v where v.proposal_id = p.id order by v.version desc limit 1)
    where p.tenant_id = v_tenant and p.id = any(v_proposals);
  delete from proposals where tenant_id = v_tenant and id = any(v_proposals) and current_version_id is null;
  get diagnostics n_proposals = row_count;

  update sites set name = '-', address = null, locality = null, lat = null, lon = null
    where tenant_id = v_tenant and customer_id = p_customer;
  update projects set title = '-' where tenant_id = v_tenant and customer_id = p_customer;
  update customers set name = '-', tax_id = null, phone = null, email = null, address = null, locality = null,
      notes = null, erased_at = now(), deleted_at = coalesce(deleted_at, now())
    where tenant_id = v_tenant and id = p_customer;

  return jsonb_build_object('loadProfiles', n_profiles, 'activities', n_activities, 'contacts', n_contacts,
    'links', n_links, 'versionsRemoved', n_versions, 'proposalsRemoved', n_proposals, 'signedKept', n_kept);
end $$;
revoke all on function app_erase_customer(uuid) from public;
grant execute on function app_erase_customer(uuid) to app_user;
`;

// B-06 files (kept in the database until a cloud store is chosen) and Q-09 the customer's data form
const m0014 = String.raw`
create table intake_links (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  token_sha256 text not null unique,
  draft jsonb not null default '{}',
  submission jsonb,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  submitted_at timestamptz,
  consent_at timestamptz,
  consent_ip text,
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index intake_links_project on intake_links (tenant_id, project_id, created_at);
alter table intake_links enable row level security;
alter table intake_links force row level security;
create policy tenant_isolation on intake_links using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
-- the form's page sees exactly the link whose token hash it presents, as the proposal portal does
create policy intake_lookup on intake_links for select
  using (token_sha256 = nullif(current_setting('app.intake_token', true), ''));
grant select, insert on intake_links to app_user;
grant update (draft, submission, revoked_at, submitted_at, consent_at, consent_ip) on intake_links to app_user;

create function app_resolve_intake_link(p_token_sha256 text)
  returns table (tenant_id uuid, link_id uuid)
  language plpgsql volatile security invoker set search_path = public as $$
begin
  perform set_config('app.intake_token', p_token_sha256, true);
  return query select l.tenant_id, l.id from intake_links l where l.token_sha256 = p_token_sha256;
end
$$;
revoke all on function app_resolve_intake_link(text) from public;
grant execute on function app_resolve_intake_link(text) to app_user;

create table files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  name text not null check (length(name) between 1 and 200),
  content_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  sha256 text not null,
  data bytea not null,
  origin text not null default 'staff' check (origin in ('staff', 'portal')),
  intake_link_id uuid,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
create index files_project on files (tenant_id, project_id, created_at);
alter table files enable row level security;
alter table files force row level security;
create policy tenant_isolation on files using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, delete on files to app_user;

-- Erasing a customer (H-04) also removes the project's files and data-form links (counted with the links).
create or replace function app_erase_customer(p_customer uuid) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := app_current_tenant();
  v_projects uuid[];
  v_proposals uuid[];
  n_profiles int; n_estimates int; n_files int; n_intake int; n_activities int; n_contacts int; n_links int; n_versions int; n_proposals int; n_kept int;
begin
  if v_tenant is null then raise exception 'app_erase_customer: no tenant'; end if;
  if not exists (select 1 from customers where id = p_customer and tenant_id = v_tenant) then return null; end if;
  select coalesce(array_agg(id), '{}') into v_projects
    from projects where tenant_id = v_tenant and customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_proposals
    from proposals where tenant_id = v_tenant and project_id = any(v_projects);

  delete from load_profiles where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_profiles = row_count;
  delete from load_estimates where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_estimates = row_count;
  n_profiles := n_profiles + n_estimates;
  delete from activities where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_activities = row_count;
  delete from contacts where tenant_id = v_tenant and customer_id = p_customer;
  get diagnostics n_contacts = row_count;
  delete from proposal_links where tenant_id = v_tenant and proposal_id = any(v_proposals);
  get diagnostics n_links = row_count;
  delete from files where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_files = row_count;
  delete from intake_links where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_intake = row_count;
  n_links := n_links + n_intake;

  delete from proposal_events e where e.tenant_id = v_tenant and e.proposal_id = any(v_proposals)
    and (e.version_id is null or e.version_id not in
      (select id from proposal_versions where tenant_id = v_tenant and status = 'signed'));
  update proposals set current_version_id = null where tenant_id = v_tenant and id = any(v_proposals);
  delete from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals) and status <> 'signed';
  get diagnostics n_versions = row_count;
  select count(*) into n_kept from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals);
  update proposals p set current_version_id = (
      select v.id from proposal_versions v where v.proposal_id = p.id order by v.version desc limit 1)
    where p.tenant_id = v_tenant and p.id = any(v_proposals);
  delete from proposals where tenant_id = v_tenant and id = any(v_proposals) and current_version_id is null;
  get diagnostics n_proposals = row_count;

  update sites set name = '-', address = null, locality = null, lat = null, lon = null
    where tenant_id = v_tenant and customer_id = p_customer;
  update projects set title = '-' where tenant_id = v_tenant and customer_id = p_customer;
  update customers set name = '-', tax_id = null, phone = null, email = null, address = null, locality = null,
      notes = null, erased_at = now(), deleted_at = coalesce(deleted_at, now())
    where tenant_id = v_tenant and id = p_customer;

  return jsonb_build_object('loadProfiles', n_profiles, 'activities', n_activities, 'contacts', n_contacts,
    'links', n_links, 'files', n_files, 'versionsRemoved', n_versions, 'proposalsRemoved', n_proposals, 'signedKept', n_kept);
end $$;
revoke all on function app_erase_customer(uuid) from public;
grant execute on function app_erase_customer(uuid) to app_user;
`;

// B-07: one queue in the database for every server and worker process (claimed with SKIP LOCKED)
const m0015 = String.raw`
alter table jobs add column payload jsonb;
alter table jobs add column worker text;
alter table jobs add column heartbeat_at timestamptz;
alter table jobs add column attempts integer not null default 0;
create index jobs_queue on jobs (created_at) where status = 'queued';

-- A runner takes queued jobs across companies, each job by one runner only, and works on each inside its
-- company's row-level security. Like the outbox, only the migration role sees every company's jobs.
create or replace function app_jobs_claim(p_worker text, p_limit int)
  returns table (id uuid, tenant_id uuid, payload jsonb)
  language sql security definer set search_path = public as $$
  update jobs j set status = 'running', started_at = now(), heartbeat_at = now(), worker = p_worker,
      attempts = j.attempts + 1
  where j.id in (
    select q.id from jobs q where q.status = 'queued' and q.payload is not null
    order by q.created_at limit p_limit for update skip locked)
  returning j.id, j.tenant_id, j.payload
$$;
revoke all on function app_jobs_claim(text, int) from public;
grant execute on function app_jobs_claim(text, int) to app_user;
create policy jobs_runner on jobs to current_user using (true) with check (true);

-- Erasing a customer (H-04) also removes the project's jobs: their input can hold consumption data.
create or replace function app_erase_customer(p_customer uuid) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  v_tenant uuid := app_current_tenant();
  v_projects uuid[];
  v_proposals uuid[];
  n_profiles int; n_estimates int; n_files int; n_intake int; n_activities int; n_contacts int; n_links int; n_versions int; n_proposals int; n_kept int;
begin
  if v_tenant is null then raise exception 'app_erase_customer: no tenant'; end if;
  if not exists (select 1 from customers where id = p_customer and tenant_id = v_tenant) then return null; end if;
  select coalesce(array_agg(id), '{}') into v_projects
    from projects where tenant_id = v_tenant and customer_id = p_customer;
  select coalesce(array_agg(id), '{}') into v_proposals
    from proposals where tenant_id = v_tenant and project_id = any(v_projects);

  delete from load_profiles where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_profiles = row_count;
  delete from load_estimates where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_estimates = row_count;
  n_profiles := n_profiles + n_estimates;
  delete from activities where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_activities = row_count;
  delete from contacts where tenant_id = v_tenant and customer_id = p_customer;
  get diagnostics n_contacts = row_count;
  delete from proposal_links where tenant_id = v_tenant and proposal_id = any(v_proposals);
  get diagnostics n_links = row_count;
  delete from files where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_files = row_count;
  delete from intake_links where tenant_id = v_tenant and project_id = any(v_projects);
  get diagnostics n_intake = row_count;
  delete from jobs where tenant_id = v_tenant and project_id = any(v_projects);
  n_links := n_links + n_intake;

  delete from proposal_events e where e.tenant_id = v_tenant and e.proposal_id = any(v_proposals)
    and (e.version_id is null or e.version_id not in
      (select id from proposal_versions where tenant_id = v_tenant and status = 'signed'));
  update proposals set current_version_id = null where tenant_id = v_tenant and id = any(v_proposals);
  delete from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals) and status <> 'signed';
  get diagnostics n_versions = row_count;
  select count(*) into n_kept from proposal_versions where tenant_id = v_tenant and proposal_id = any(v_proposals);
  update proposals p set current_version_id = (
      select v.id from proposal_versions v where v.proposal_id = p.id order by v.version desc limit 1)
    where p.tenant_id = v_tenant and p.id = any(v_proposals);
  delete from proposals where tenant_id = v_tenant and id = any(v_proposals) and current_version_id is null;
  get diagnostics n_proposals = row_count;

  update sites set name = '-', address = null, locality = null, lat = null, lon = null
    where tenant_id = v_tenant and customer_id = p_customer;
  update projects set title = '-' where tenant_id = v_tenant and customer_id = p_customer;
  update customers set name = '-', tax_id = null, phone = null, email = null, address = null, locality = null,
      notes = null, erased_at = now(), deleted_at = coalesce(deleted_at, now())
    where tenant_id = v_tenant and id = p_customer;

  return jsonb_build_object('loadProfiles', n_profiles, 'activities', n_activities, 'contacts', n_contacts,
    'links', n_links, 'files', n_files, 'versionsRemoved', n_versions, 'proposalsRemoved', n_proposals, 'signedKept', n_kept);
end $$;
revoke all on function app_erase_customer(uuid) from public;
grant execute on function app_erase_customer(uuid) to app_user;
`;

// Q-08: a one-time code by email before signing, kept with the signature's evidence
const m0016 = String.raw`
create table signature_otps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  version_id uuid not null references proposal_versions(id) on delete cascade,
  email text not null,
  code_sha256 text not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz
);
create index signature_otps_version on signature_otps (tenant_id, version_id, created_at desc);
alter table signature_otps enable row level security;
alter table signature_otps force row level security;
create policy tenant_isolation on signature_otps using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert on signature_otps to app_user;
grant update (attempts, verified_at) on signature_otps to app_user;
-- sending a code is part of the signature's record
alter table proposal_events drop constraint proposal_events_kind_check;
alter table proposal_events add constraint proposal_events_kind_check check (kind in
  ('created','versionCreated','submitted','approved','linkCreated','linkRevoked','viewed','signed','declined','otpSent'));
`;

// E-09: the modules' orientation on a site, for production from a typical year
const m0017 = String.raw`
alter table sites add column pv_tilt_deg double precision check (pv_tilt_deg between 0 and 90);
alter table sites add column pv_azimuth_deg double precision check (pv_azimuth_deg between 0 and 360);
`;

// F-08, F-09: the connection's phases, which with its amps give its capacity
const m0018 = String.raw`
alter table sites add column connection_phases smallint check (connection_phases in (1, 3));
`;

// B-06: a small preview of an image file, made by the browser that uploads it
const m0019 = String.raw`
alter table files add column thumbnail bytea;
alter table files add column thumbnail_type text check (thumbnail_type in ('image/jpeg', 'image/webp', 'image/png'));
alter table files add constraint files_thumbnail_pair check ((thumbnail is null) = (thumbnail_type is null));
alter table files add constraint files_thumbnail_size check (thumbnail is null or octet_length(thumbnail) <= 65536);
`;

// H-02: indexes under the foreign keys that reads follow. Found by the load test: right after a bulk load,
// before the statistics caught up, the search joined projects to customers as a nested loop over every pair
// (0.66 s a query with 2,000 customers); with the index the same plan costs one lookup a customer.
const m0020 = String.raw`
create index projects_customer on projects (tenant_id, customer_id);
create index projects_site on projects (tenant_id, site_id) where site_id is not null;
create index proposal_links_proposal on proposal_links (tenant_id, proposal_id);
create index proposal_versions_design on proposal_versions (tenant_id, design_id);
create index memberships_user on memberships (user_id);
`;

// CAT-06: the company's picture library (products, its own photos) and an item's picture. A picture a
// proposal shows is copied into the version, so deleting it here never changes a sent document.
const m0021 = String.raw`
create table company_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null check (length(name) between 1 and 200),
  content_type text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes integer not null check (size_bytes between 1 and 1048576),
  sha256 text not null,
  data bytea not null,
  thumbnail bytea,
  thumbnail_type text check (thumbnail_type in ('image/jpeg', 'image/webp', 'image/png')),
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  check ((thumbnail is null) = (thumbnail_type is null)),
  check (thumbnail is null or octet_length(thumbnail) <= 65536)
);
create index company_images_tenant on company_images (tenant_id, created_at desc);
alter table company_images enable row level security;
alter table company_images force row level security;
create policy tenant_isolation on company_images using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on company_images to app_user;

alter table catalog_items add column image_id uuid;
alter table catalog_items add constraint catalog_items_image_fk
  foreign key (tenant_id, image_id) references company_images (tenant_id, id) on delete set null (image_id);
create index catalog_items_image on catalog_items (tenant_id, image_id) where image_id is not null;
`;

/**
 * A company's link to a Google Sheet run by the sheet's Apps Script (apps/sheet-script): the address, the
 * sheet user, and the device token the sheet gave when the connection was made (sealed with the server's
 * key; the password itself is never kept). Sync state keeps, per synced row, the sheet's version and a
 * hash of the fields both sides last agreed on, to tell which side changed.
 */
const m0022 = String.raw`
create table sheet_connections (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  url text not null check (url ~ '^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'),
  username text not null check (length(username) between 1 and 100),
  device_token_sealed text not null,
  default_customer_kind text not null default 'business'
    check (default_customer_kind in ('individual', 'business', 'nonProfit')),
  default_vat_reclaim boolean not null default false,
  last_pull_at text,
  last_sync jsonb,
  sync_started_at timestamptz,
  created_by uuid references users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table sheet_connections enable row level security;
alter table sheet_connections force row level security;
create policy tenant_isolation on sheet_connections using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on sheet_connections to app_user;

create table sheet_sync_state (
  tenant_id uuid not null references tenants(id) on delete cascade,
  tbl text not null check (tbl in ('customers', 'projects', 'designs', 'proposals', 'activities', 'items', 'settings')),
  id text not null,
  sheet_version integer not null,
  hash text not null,
  extra_hash text,
  synced_at timestamptz not null default now(),
  primary key (tenant_id, tbl, id)
);
alter table sheet_sync_state enable row level security;
alter table sheet_sync_state force row level security;
create policy tenant_isolation on sheet_sync_state using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on sheet_sync_state to app_user;
`;

const m0023 = String.raw`
-- The sizing wizard (W-01): one saved set of answers per project, with the last job it started.
create table sizing_wizards (
  tenant_id uuid not null,
  project_id uuid not null,
  answers jsonb not null,
  last_job_id uuid,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, project_id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id) on delete cascade
);
alter table sizing_wizards enable row level security;
alter table sizing_wizards force row level security;
create policy tenant_isolation on sizing_wizards using (tenant_id = app_current_tenant()) with check (tenant_id = app_current_tenant());
grant select, insert, update, delete on sizing_wizards to app_user;
create trigger sizing_wizards_touch before update on sizing_wizards for each row execute function app_touch_updated_at();
`;

export const MIGRATIONS: readonly Migration[] = [
  { id: "0001_init", sql: m0001 },
  { id: "0002_designs", sql: m0002 },
  { id: "0003_proposals", sql: m0003 },
  { id: "0004_load_profiles", sql: m0004 },
  { id: "0005_portal_lookup_policy", sql: m0005 },
  { id: "0006_team", sql: m0006 },
  { id: "0007_catalog", sql: m0007 },
  { id: "0008_design_bom", sql: m0008 },
  { id: "0009_jobs", sql: m0009 },
  { id: "0010_proposal_templates", sql: m0010 },
  { id: "0011_privacy", sql: m0011 },
  { id: "0012_email_outbox", sql: m0012 },
  { id: "0013_load_estimates", sql: m0013 },
  { id: "0014_files_intake", sql: m0014 },
  { id: "0015_job_queue", sql: m0015 },
  { id: "0016_signature_otp", sql: m0016 },
  { id: "0017_site_orientation", sql: m0017 },
  { id: "0018_connection_phases", sql: m0018 },
  { id: "0019_file_thumbnails", sql: m0019 },
  { id: "0020_foreign_key_indexes", sql: m0020 },
  { id: "0021_company_images", sql: m0021 },
  { id: "0022_sheet_sync", sql: m0022 },
  { id: "0023_sizing_wizards", sql: m0023 },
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
  "proposals",
  "proposal_versions",
  "proposal_links",
  "proposal_events",
  "load_profiles",
  "invitations",
  "catalog_items",
  "price_lists",
  "prices",
  "jobs",
  "proposal_templates",
  "email_outbox",
  "load_estimates",
  "intake_links",
  "files",
  "signature_otps",
  "company_images",
  "sheet_connections",
  "sheet_sync_state",
  "sizing_wizards",
] as const;
