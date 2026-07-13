-- Fix: Add media_type column to messages_crmecoup table
-- This is needed because campaigns-process tries to insert media_type but the column doesn't exist

-- Check if column exists first
DO $$ 
BEGIN
    IF NOT EXISTS (
        SELECT 1 
        FROM information_schema.columns 
        WHERE table_name = 'messages_crmecoup' 
        AND column_name = 'media_type'
        AND table_schema = 'public'
    ) THEN
        ALTER TABLE public.messages_crmecoup 
        ADD COLUMN media_type VARCHAR(50);
        
        COMMENT ON COLUMN public.messages_crmecoup.media_type IS 'Type of media file: image, video, document, audio';
        
        RAISE NOTICE 'Column media_type added to messages_crmecoup table';
    ELSE
        RAISE NOTICE 'Column media_type already exists in messages_crmecoup table';
    END IF;
END $$;
