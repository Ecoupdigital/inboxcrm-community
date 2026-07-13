-- Migração para adicionar campos de imagem de perfil aos contatos
-- Adiciona suporte a cache de imagens da API UAZ

-- Adicionar campos de imagem na tabela contacts_crmecoup
ALTER TABLE public.contacts_crmecoup 
ADD COLUMN avatar_url TEXT,
ADD COLUMN avatar_preview_url TEXT,
ADD COLUMN avatar_cached_at TIMESTAMP WITH TIME ZONE,
ADD COLUMN uaz_wa_chatid TEXT,
ADD COLUMN uaz_data_cached_at TIMESTAMP WITH TIME ZONE;

-- Criar índices para otimizar consultas
CREATE INDEX idx_contacts_avatar_cached_at_crmecoup ON public.contacts_crmecoup(avatar_cached_at);
CREATE INDEX idx_contacts_uaz_wa_chatid_crmecoup ON public.contacts_crmecoup(uaz_wa_chatid);
CREATE INDEX idx_contacts_phone_lookup_crmecoup ON public.contacts_crmecoup(phone) WHERE phone IS NOT NULL;

-- Comentários para documentar os novos campos
COMMENT ON COLUMN public.contacts_crmecoup.avatar_url IS 'URL da imagem de perfil em tamanho original (full)';
COMMENT ON COLUMN public.contacts_crmecoup.avatar_preview_url IS 'URL da imagem de perfil em tamanho preview (otimizada)';
COMMENT ON COLUMN public.contacts_crmecoup.avatar_cached_at IS 'Timestamp de quando a imagem foi cached pela última vez';
COMMENT ON COLUMN public.contacts_crmecoup.uaz_wa_chatid IS 'ID do chat no WhatsApp obtido da API UAZ';
COMMENT ON COLUMN public.contacts_crmecoup.uaz_data_cached_at IS 'Timestamp de quando os dados da UAZ foram cached pela última vez';

-- Função para limpar cache expirado (executar periodicamente)
CREATE OR REPLACE FUNCTION clean_expired_contact_cache()
RETURNS void AS $$
BEGIN
    -- Limpar cache de imagens com mais de 7 dias
    UPDATE public.contacts_crmecoup 
    SET 
        avatar_url = NULL,
        avatar_preview_url = NULL,
        avatar_cached_at = NULL
    WHERE avatar_cached_at < NOW() - INTERVAL '7 days';
    
    -- Limpar cache de dados UAZ com mais de 1 dia
    UPDATE public.contacts_crmecoup 
    SET 
        uaz_data_cached_at = NULL
    WHERE uaz_data_cached_at < NOW() - INTERVAL '1 day';
END;
$$ LANGUAGE plpgsql;
