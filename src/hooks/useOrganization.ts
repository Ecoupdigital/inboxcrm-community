import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface Organization {
  id: string;
  name: string;
  lead_creation_mode: 'automatic' | 'manual';
  created_at: string;
  updated_at: string;
}

export function useOrganization() {
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    if (user) {
      fetchOrganization();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const fetchOrganization = async () => {
    if (!user?.id) { setLoading(false); return; }
    try {
      setLoading(true);

      // Get user's organization through membership
      const { data: membership, error: membershipError } = await supabase
        .from('memberships_crmecoup')
        .select('org_id')
        .eq('user_id', user.id)
        .limit(1)
        .maybeSingle();

      if (membershipError) throw membershipError;
      // BUG: maybeSingle() retorna null se o usuário não tem membership -> membership.org_id
      // crashava. Guard honesto.
      if (!membership) {
        setOrganization(null);
        return;
      }

      // Get organization details
      const { data: orgData, error: orgError } = await supabase
        .from('organizations_crmecoup')
        .select('*')
        .eq('id', membership.org_id)
        .single();

      if (orgError) throw orgError;

      setOrganization(orgData as unknown as Organization);
    } catch (err) {
      console.error('Error fetching organization:', err);
      setError(err instanceof Error ? err.message : 'Error fetching organization');
    } finally {
      setLoading(false);
    }
  };

  const updateLeadCreationMode = async (mode: 'automatic' | 'manual') => {
    if (!organization) return;

    try {
      const { data, error } = await supabase
        .from('organizations_crmecoup')
        .update({ lead_creation_mode: mode })
        .eq('id', organization.id)
        .select()
        .single();

      if (error) throw error;

      setOrganization(data as unknown as Organization);
      return data;
    } catch (err) {
      console.error('Error updating lead creation mode:', err);
      throw err;
    }
  };

  return {
    organization,
    loading,
    error,
    fetchOrganization,
    updateLeadCreationMode,
  };
}
