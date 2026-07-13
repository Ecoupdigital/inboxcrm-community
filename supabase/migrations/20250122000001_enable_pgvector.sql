-- =====================================================
-- ENABLE PGVECTOR EXTENSION
-- Migration: 20250122000001_enable_pgvector.sql
-- Description: Habilita a extensão pgvector para busca vetorial
-- =====================================================

-- Habilitar extensão pgvector (necessária para embeddings)
CREATE EXTENSION IF NOT EXISTS vector;

-- Comentário
COMMENT ON EXTENSION vector IS 'Suporte a operações de busca vetorial para embeddings de AI';
