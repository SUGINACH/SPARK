#!/bin/sh
# Runs once, when the database volume is created: roles, passwords and the SPARK database.
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" -f /spark/postgres-roles.sql
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" \
  -v owner_pw="$SPARK_OWNER_PASSWORD" -v app_pw="$SPARK_APP_PASSWORD" <<'SQL'
alter role spark_owner password :'owner_pw';
alter role spark_app password :'app_pw';
create database spark owner spark_owner;
SQL
