-- Create a function to setup initial CRM data for organizations
CREATE OR REPLACE FUNCTION setup_initial_crm_data(org_id uuid)
RETURNS void AS $$
DECLARE
    pipeline_id uuid;
    stage1_id uuid;
    stage2_id uuid;
    stage3_id uuid;
    stage4_id uuid;
    contact1_id uuid;
    contact2_id uuid;
BEGIN
    -- Create default pipeline
    INSERT INTO pipelines_crmecoup (name, is_default, org_id)
    VALUES ('Pipeline Principal', true, org_id)
    RETURNING id INTO pipeline_id;
    
    -- Create default stages and get their IDs
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Leads', 0, org_id, pipeline_id)
    RETURNING id INTO stage1_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Qualificação', 1, org_id, pipeline_id)
    RETURNING id INTO stage2_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Proposta', 2, org_id, pipeline_id)
    RETURNING id INTO stage3_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Negociação', 3, org_id, pipeline_id)
    RETURNING id INTO stage4_id;
    
    INSERT INTO stages_crmecoup (name, position, org_id, pipeline_id)
    VALUES ('Fechado', 4, org_id, pipeline_id);
    
    -- Create sample contacts
    INSERT INTO contacts_crmecoup (name, email, phone, org_id)
    VALUES ('João Silva', 'joao@exemplo.com', '(11) 99999-9999', org_id)
    RETURNING id INTO contact1_id;
    
    INSERT INTO contacts_crmecoup (name, email, phone, org_id)
    VALUES ('Maria Santos', 'maria@exemplo.com', '(11) 88888-8888', org_id)
    RETURNING id INTO contact2_id;
    
    -- Create sample deals using the first stage
    INSERT INTO deals_crmecoup (title, value, stage_id, contact_id, org_id, pipeline_id, intent)
    VALUES 
        ('Empresa ABC - Sistema CRM', 50000, stage1_id, contact1_id, org_id, pipeline_id, 'Cliente interessado em sistema completo de CRM'),
        ('StartupXYZ - Integração API', 25000, stage1_id, contact2_id, org_id, pipeline_id, 'Necessita integração com sistemas existentes');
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

-- Create a default organization and setup for existing users
DO $$
DECLARE
    user_record RECORD;
    org_id uuid;
BEGIN
    -- Loop through authenticated users who don't have an organization
    FOR user_record IN 
        SELECT id as user_id, email
        FROM auth.users
        WHERE id NOT IN (SELECT DISTINCT user_id FROM memberships_crmecoup WHERE user_id IS NOT NULL)
    LOOP
        -- Create organization for this user
        INSERT INTO organizations_crmecoup (name)
        VALUES (COALESCE(user_record.email, 'Minha Empresa') || ' - CRM')
        RETURNING id INTO org_id;
        
        -- Add user to organization as admin
        INSERT INTO memberships_crmecoup (user_id, org_id, role)
        VALUES (user_record.user_id, org_id, 'admin');
        
        -- Setup initial CRM data (will be handled by trigger)
    END LOOP;
END $$;