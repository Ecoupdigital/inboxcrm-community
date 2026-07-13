-- ONDA 0 / GES-CH-01: excluir canal NAO pode mais apagar conversas+mensagens.
-- Conversas ficam orfas de canal (channel_id NULL) mas legiveis no inbox.
-- Quem quer apagar tudo usa o fluxo explicito (DeleteChannelDialog com checkbox
-- marcado / uazapi-instance delete-with-data delete_messages=true), que ja
-- deleta mensagens e conversas ANTES do canal.
ALTER TABLE public.conversations_crmecoup
  ALTER COLUMN channel_id DROP NOT NULL;

ALTER TABLE public.conversations_crmecoup
  DROP CONSTRAINT conversations_crmecoup_channel_id_fkey;

ALTER TABLE public.conversations_crmecoup
  ADD CONSTRAINT conversations_crmecoup_channel_id_fkey
  FOREIGN KEY (channel_id) REFERENCES public.channels_crmecoup(id)
  ON DELETE SET NULL;

COMMENT ON COLUMN public.conversations_crmecoup.channel_id IS
  'ONDA0 GES-CH-01: NULL = canal removido (conversa preservada). UI mostra "canal removido" e bloqueia envio.';
