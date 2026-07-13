-- Migration: MELH-015 - Trigger SQL para atualização de timestamp de conversas
-- Objetivo: Garantir que a conversa suba no topo da lista quando uma nova mensagem for inserida.

CREATE OR REPLACE FUNCTION public.handle_new_message_update_conversation_crmecoup()
RETURNS TRIGGER AS $$
BEGIN
    -- Atualiza tanto o updated_at quanto o last_message_at para garantir compatibilidade
    -- com diferentes formas de ordenação no Inbox.
    UPDATE public.conversations_crmecoup
    SET 
        updated_at = now(),
        last_message_at = now()
    WHERE id = NEW.conversation_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER; -- SECURITY DEFINER garante que o trigger funcione independente de RLS do usuário

-- Garantir que o trigger seja disparado após a inserção de uma mensagem
DROP TRIGGER IF EXISTS trigger_update_conversation_timestamp_crmecoup ON public.messages_crmecoup;
CREATE TRIGGER trigger_update_conversation_timestamp_crmecoup
AFTER INSERT ON public.messages_crmecoup
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_message_update_conversation_crmecoup();

-- Comentário para documentação
COMMENT ON FUNCTION public.handle_new_message_update_conversation_crmecoup() IS 'Atualiza o timestamp da conversa (MELH-015) sempre que uma nova mensagem é inserida.';
