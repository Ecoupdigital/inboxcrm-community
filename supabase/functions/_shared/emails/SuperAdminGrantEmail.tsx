import { Text, Button, Section, Link } from '@react-email/components';
import * as React from 'react';
import { BrandLayout, styles } from './BrandLayout.tsx';

interface SuperAdminGrantEmailProps {
  /** Magic link de acesso sem senha (action_link do generateLink). */
  loginUrl: string;
  /** Email de quem recebeu o acesso (exibido no rodapé). */
  userEmail: string;
  /** Nome/email de quem concedeu o acesso (opcional). */
  grantedBy?: string;
}

export function SuperAdminGrantEmail({ loginUrl, userEmail, grantedBy }: SuperAdminGrantEmailProps) {
  return (
    <BrandLayout preview="Você agora é super admin do inboxcrm">
      <Text style={styles.heading}>Você agora é super admin</Text>

      <Text style={styles.paragraph}>
        Sua conta recebeu acesso de <span style={styles.code}>super admin</span> no
        inboxcrm. Isso dá controle total do sistema: todas as organizações,
        resellers, planos e configurações globais.
      </Text>

      <Text style={styles.paragraph}>
        Clique no botão abaixo para entrar direto no painel administrativo, sem
        senha. Esse link é válido por 1 hora.
      </Text>

      <Section style={{ margin: '32px 0', textAlign: 'center' }}>
        <Button href={loginUrl} style={styles.button}>
          Acessar painel admin →
        </Button>
      </Section>

      <Text style={styles.mono}>
        // ou copie e cole este link no navegador:
      </Text>
      <Text style={{ ...styles.mono, wordBreak: 'break-all', marginTop: '4px' }}>
        <Link href={loginUrl} style={{ color: '#6c47ff' }}>
          {loginUrl}
        </Link>
      </Text>

      <Text style={{ ...styles.paragraph, marginTop: '24px' }}>
        Onde encontrar:
      </Text>
      <Text style={styles.mono}>
        1. /admin/organizations - todas as organizações
        <br />
        2. /admin/resellers - resellers e billing
        <br />
        3. /admin/super-admins - gerenciar outros super admins
      </Text>

      {grantedBy ? (
        <Text style={{ ...styles.mono, marginTop: '24px', fontSize: '11px' }}>
          // acesso concedido por {grantedBy}
        </Text>
      ) : null}

      <Text style={{ ...styles.mono, marginTop: grantedBy ? '4px' : '24px', fontSize: '11px' }}>
        // email enviado para {userEmail}
      </Text>
    </BrandLayout>
  );
}

export default SuperAdminGrantEmail;
