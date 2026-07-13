-- Create a function to setup initial CRM data for organizations
CREATE OR REPLACE FUNCTION setup_initial_crm_data(org_id uuid)
RETURNS void AS $$
DECLARE
    pipeline_id uuid;
    stage1_id uuid;
    stage2_id uuid;
    stage3_id uuid;
    stage4_id uuid;
    stage5_id uuid;
    contact1_id uuid;
    contact2_id uuid;
BEGIN
    -- Create default pipeline
    INSERT INTO pipelines_crmecoup (name, is_default, org_id)
    VALUES ('Pipeline Principal', true, org_id)
    RETURNING id INTO pipeline_id;
    
    -- Create default stages
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES 
        ('Leads', 0, org_id, pipeline_id),
        ('Qualificação', 1, org_id, pipeline_id),
        ('Proposta', 2, org_id, pipeline_id),
        ('Negociação', 3, org_id, pipeline_id),
        ('Fechado', 4, org_id, pipeline_id)
    RETURNING id INTO stage1_id;
    
    -- Create sample contacts
    INSERT INTO contacts_crmecoup (name, email, phone, org_id)
    VALUES 
        ('João Silva', 'joao@exemplo.com', '(11) 99999-9999', org_id),
        ('Maria Santos', 'maria@exemplo.com', '(11) 88888-8888', org_id)
    RETURNING id INTO contact1_id;
    
    -- Get the first stage for sample deals
    SELECT id INTO stage1_id FROM stages_crmecoup 
    WHERE org_id = org_id AND pipeline_id = pipeline_id 
    ORDER BY position LIMIT 1;
    
    -- Get contacts
    SELECT id INTO contact1_id FROM contacts_crmecoup 
    WHERE org_id = org_id LIMIT 1;
    
    SELECT id INTO contact2_id FROM contacts_crmecoup 
    WHERE org_id = org_id OFFSET 1 LIMIT 1;
    
    -- Create sample deals
    IF stage1_id IS NOT NULL AND contact1_id IS NOT NULL THEN
        INSERT INTO deals_crmecoup (title, value, stage_id, contact_id, org_id, pipeline_id, intent)
        VALUES 
            ('Empresa ABC - Sistema CRM', 50000, stage1_id, contact1_id, org_id, pipeline_id, 'Cliente interessado em sistema completo de CRM'),
            ('StartupXYZ - Integração API', 25000, stage1_id, contact2_id, org_id, pipeline_id, 'Necessita integração com sistemas existentes');
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Create trigger to setup CRM data when a new organization is created
CREATE OR REPLACE FUNCTION handle_new_organization_crm()
RETURNS trigger AS $$
BEGIN
    -- Setup initial CRM data for the new organization
    PERFORM setup_initial_crm_data(NEW.id);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Add trigger to organizations table
DROP TRIGGER IF EXISTS on_organization_created_setup_crm ON organizations_crmecoup;
CREATE TRIGGER on_organization_created_setup_crm
    AFTER INSERT ON organizations_crmecoup
    FOR EACH ROW
    EXECUTE FUNCTION handle_new_organization_crm();

-- Create a default organization for existing users who don't have one
DO $$
DECLARE
    user_record RECORD;
    org_id uuid;
BEGIN
    -- Loop through all users in memberships who don't have an organization
    FOR user_record IN 
        SELECT DISTINCT auth.users.id as user_id, auth.users.email
        FROM auth.users
        LEFT JOIN memberships_crmecoup ON auth.users.id = memberships_crmecoup.user_id
        WHERE memberships_crmecoup.user_id IS NULL
    LOOP
        -- Create organization for this user
        INSERT INTO organizations_crmecoup (name)
        VALUES (COALESCE(user_record.email, 'Minha Empresa') || ' - CRM')
        RETURNING id INTO org_id;
        
        -- Add user to organization as admin
        INSERT INTO memberships_crmecoup (user_id, org_id, role)
        VALUES (user_record.user_id, org_id, 'admin');
        
        -- Setup initial CRM data will be handled by the trigger
    END LOOP;
END $$;