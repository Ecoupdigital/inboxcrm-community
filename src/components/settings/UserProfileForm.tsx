import React, { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useOrganizationContext } from '@/contexts/OrganizationContext';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { User, Mail, Phone, Briefcase } from 'lucide-react';

interface UserProfile {
  id: string;
  nome: string;
  nome_usuario?: string;
  email: string;
  telefone?: string;
  cargo?: string;
  avatar_url?: string;
}

export function UserProfileForm() {
  const { user } = useAuth();
  const { currentOrganization } = useOrganizationContext();
  const { toast } = useToast();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      fetchProfile();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const fetchProfile = async () => {
    try {
      setLoading(true);
      
      const { data, error } = await supabase
        .from('profiles_crmecoup')
        .select('*')
        .eq('user_id', user!.id)
        .single();

      if (error && error.code !== 'PGRST116') { // PGRST116 = not found
        throw error;
      }

      if (data) {
        setProfile(data as unknown as UserProfile);
      } else {
        // Criar perfil se não existir
        await createProfile();
      }
    } catch (err) {
      console.error('Error fetching profile:', err);
      toast({
        title: "Erro ao carregar perfil",
        description: "Não foi possível carregar suas informações.",
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  const createProfile = async () => {
    if (!user) return;

    try {
      if (!currentOrganization?.id) {
        throw new Error('Organização não encontrada');
      }

      const newProfile = {
        user_id: user.id,
        org_id: currentOrganization.id,
        nome: user.email?.split('@')[0] || 'Usuário',
        email: user.email || '',
      };

      const { data, error } = await supabase
        .from('profiles_crmecoup')
        .insert(newProfile)
        .select()
        .single();

      if (error) throw error;

      setProfile(data as unknown as UserProfile);
      toast({
        title: "Perfil criado!",
        description: "Seu perfil foi criado com sucesso."
      });
    } catch (err) {
      console.error('Error creating profile:', err);
      toast({
        title: "Erro ao criar perfil",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
    }
  };

  const updateProfile = async (updatedData: Partial<UserProfile>) => {
    if (!profile) return;

    try {
      setSaving(true);

      const { error } = await supabase
        .from('profiles_crmecoup')
        .update(updatedData)
        .eq('id', profile.id);

      if (error) throw error;

      setProfile({ ...profile, ...updatedData });
      toast({
        title: "Perfil atualizado!",
        description: "Suas informações foram salvas com sucesso."
      });
    } catch (err) {
      console.error('Error updating profile:', err);
      toast({
        title: "Erro ao salvar",
        description: err instanceof Error ? err.message : "Erro inesperado",
        variant: "destructive"
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    
    const updatedData = {
      nome: formData.get('nome') as string,
      nome_usuario: formData.get('nome_usuario') as string || null,
      telefone: formData.get('telefone') as string || null,
      cargo: formData.get('cargo') as string || null,
    };

    updateProfile(updatedData as Partial<UserProfile>);
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="text-center">Carregando perfil...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <User className="h-5 w-5" />
          Meu Perfil
        </CardTitle>
        <CardDescription>
          Gerencie suas informações pessoais e de contato.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="nome">Nome Completo *</Label>
              <Input
                id="nome"
                name="nome"
                defaultValue={profile?.nome || ''}
                required
                placeholder="Seu nome completo"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="nome_usuario">Nome de Usuário</Label>
              <Input
                id="nome_usuario"
                name="nome_usuario"
                defaultValue={profile?.nome_usuario || ''}
                placeholder="Como prefere ser chamado"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                name="email"
                type="email"
                value={profile?.email || ''}
                disabled
                className="pl-10"
                placeholder="seu@email.com"
              />
            </div>
            <p className="text-sm text-muted-foreground">
              O email não pode ser alterado aqui. Entre em contato com o administrador.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="telefone">Telefone</Label>
              <div className="relative">
                <Phone className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="telefone"
                  name="telefone"
                  type="tel"
                  defaultValue={profile?.telefone || ''}
                  className="pl-10"
                  placeholder="(11) 99999-9999"
                />
              </div>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="cargo">Cargo</Label>
              <div className="relative">
                <Briefcase className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="cargo"
                  name="cargo"
                  defaultValue={profile?.cargo || ''}
                  className="pl-10"
                  placeholder="Seu cargo na empresa"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4">
            <Button type="submit" disabled={saving}>
              {saving ? "Salvando..." : "Salvar Alterações"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
