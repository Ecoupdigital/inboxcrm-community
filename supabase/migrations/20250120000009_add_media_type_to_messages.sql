-- Add media_type column to messages_crmecoup table
ALTER TABLE messages_crmecoup 
ADD COLUMN IF NOT EXISTS media_type VARCHAR(50);

-- Add comment to explain the column
COMMENT ON COLUMN messages_crmecoup.media_type IS 'Type of media file: image, video, document, audio';
