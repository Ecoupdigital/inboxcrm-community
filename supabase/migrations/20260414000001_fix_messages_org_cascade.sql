-- Fix: messages_crmecoup.org_id FK was NO ACTION instead of CASCADE
-- This blocked organization deletion with 409 Conflict error
ALTER TABLE messages_crmecoup
  DROP CONSTRAINT IF EXISTS messages_crmecoup_org_id_fkey,
  ADD CONSTRAINT messages_crmecoup_org_id_fkey
    FOREIGN KEY (org_id) REFERENCES organizations_crmecoup(id) ON DELETE CASCADE;
