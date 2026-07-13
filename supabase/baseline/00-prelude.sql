-- 00-prelude.sql
-- O que precisa existir ANTES de 01-schema.sql ser aplicado.
-- Gerado manualmente (não vem do pg_dump). Ver docs/standalone/BASELINE.md.

-- Extensões usadas pelo schema. A imagem supabase/postgres já traz binários
-- de pg_cron/pg_net/pgvector/pg_trgm/pgcrypto instalados; aqui só garantimos
-- que ficam ATIVADAS antes do schema (CREATE TABLE/triggers dependem delas:
-- pg_cron -> jobs agendados, pg_net -> net.http_post nas triggers de
-- automação, vector -> embeddings/RAG, pg_trgm -> busca fuzzy, pgcrypto ->
-- gen_random_uuid()).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Publication de realtime, criada de forma idempotente ANTES do schema.
-- `supabase db dump` já neutraliza a linha "CREATE PUBLICATION
-- supabase_realtime" original (não aparece em 01-schema.sql), mas as 5
-- linhas "ALTER PUBLICATION supabase_realtime ADD TABLE ..." SÃO
-- reproduzidas cruas em 01-schema.sql -- por isso a publication precisa
-- existir antes, senão o ALTER falha com "publication does not exist".
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END $$;

-- NOTA: RLS policies do schema public chamam "auth"."jwt"() (ex: "Only
-- service role can access api_credentials_meta"). Num projeto Supabase web
-- REAL essa função já existe (instalada pela plataforma/GoTrue) -- por
-- isso NÃO é criada aqui. Só falta no self-host puro (imagem
-- supabase/postgres só traz auth.uid()/auth.role()/auth.email() via
-- init-scripts); o shim pra isso vive em
-- supabase/baseline/replay-only-shims.sql, aplicado SÓ pelo
-- replay-test.sh (ver docs/standalone/BASELINE.md).
