-- replay-only-shims.sql
-- USADO APENAS por scripts/standalone/replay-test.sh (prova em docker
-- local). NÃO faz parte do que o INSTALL.md manda aplicar num projeto
-- Supabase web real -- lá essas funções já existem, instaladas pela
-- plataforma (GoTrue/PostgREST).
--
-- Por quê: o schema "auth" na imagem supabase/postgres (self-host) só tem
-- auth.uid()/auth.role()/auth.email() (criados pelos init-scripts da
-- imagem). auth.jwt() não vem. RLS policies do dump do prod chamam
-- "auth"."jwt"() (ex: "Only service role can access api_credentials_meta",
-- "Service role can manage all executions"), então sem isso o replay
-- quebra com "function auth.jwt() does not exist".
--
-- Por quê precisa rodar como supabase_admin (não postgres): o schema
-- "auth" é owned por "supabase_admin" na imagem self-host; a role
-- "postgres" não tem CREATE nesse schema (permission denied for schema
-- auth). replay-test.sh conecta como supabase_admin só para este arquivo,
-- ANTES de aplicar 00-prelude.sql/01-schema.sql (que seguem usando a role
-- "postgres", igual a um projeto Supabase web real).
--
-- Implementação idêntica à usada pela plataforma hospedada (lê o claim JWT
-- setado por PostgREST via `SET request.jwt.claims`).
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb
LANGUAGE sql STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('request.jwt.claims', true), ''),
    NULLIF(current_setting('request.jwt.claim', true), '')
  )::jsonb
$$;

-- Mesmo motivo: storage.buckets no self-host mínimo só tem
-- (id, name, owner, created_at, updated_at). As colunas public/
-- file_size_limit/allowed_mime_types são adicionadas pelas migrations do
-- serviço storage-api real (que não roda aqui, só o Postgres). Num projeto
-- Supabase web essas colunas já existem. supabase/baseline/03-storage.sql
-- (o INSERT INTO storage.buckets real) depende delas.
ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS public boolean DEFAULT false;
ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS file_size_limit bigint;
ALTER TABLE storage.buckets ADD COLUMN IF NOT EXISTS allowed_mime_types text[];
