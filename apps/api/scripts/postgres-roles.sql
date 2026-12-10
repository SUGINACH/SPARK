-- Roles for a SPARK PostgreSQL cluster, created once by an administrator (passwords are set separately).
--
--   spark_owner  owns the database and runs the migrations. Not a superuser, no BYPASSRLS.
--   app_user     the application's privileges, granted by the migrations. Cannot log in.
--   spark_app    the API's login role: a member of app_user, not an owner and without BYPASSRLS, so
--                row-level security applies to every query it makes (ADR-0006). Run the API with
--                DB_ASSUME_ROLE=false when it connects as spark_app.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'spark_owner') then
    create role spark_owner login nosuperuser nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'spark_app') then
    create role spark_app login nosuperuser nobypassrls in role app_user;
  end if;
end
$$;
