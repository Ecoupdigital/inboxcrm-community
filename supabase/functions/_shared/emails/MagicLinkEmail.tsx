import { Text, Button, Section, Link } from '@react-email/components';
import * as React from 'react';
import { BrandLayout, styles } from './BrandLayout.tsx';

interface MagicLinkEmailProps {
  loginUrl: string;
  userEmail: string;
  planName: string; // 'starter' | 'pro' | 'unlimited'
}

export function MagicLinkEmail({ loginUrl, userEmail, planName }: MagicLinkEmailProps) {
  return (
    <BrandLayout preview={`seu acesso ao inboxcrm esta pronto (${planName})`}>
      <Text style={styles.heading}>bem-vindo ao inboxcrm</Text>

      <Text style={styles.paragraph}>
        pagamento confirmado. sua conta <span style={styles.code}>{planName}</span> esta
        ativa e pronta pra uso.
      </Text>

      <Text style={styles.paragraph}>
        clique no botao abaixo pra fazer seu primeiro acesso sem senha. esse link
        e valido por 1 hora.
      </Text>

      <Section style={{ margin: '32px 0', textAlign: 'center' }}>
        <Button href={loginUrl} style={styles.button}>
          acessar painel →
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
        o que voce pode fazer agora:
      </Text>
      <Text style={styles.mono}>
        1. configurar sua subconta asaas (receber pagamentos)
        <br />
        2. convidar clientes pra sua plataforma white-label
        <br />
        3. conectar whatsapp via uazapi no painel de canais
      </Text>

      <Text style={{ ...styles.mono, marginTop: '24px', fontSize: '11px' }}>
        // email enviado para {userEmail}
      </Text>
    </BrandLayout>
  );
}

export default MagicLinkEmail;
