#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<'SQL'
\getenv password DB_PASSWORD
CREATE ROLE cats LOGIN PASSWORD :'password';
CREATE DATABASE cats OWNER cats;
SQL
