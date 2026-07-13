import { Text, Button, Section } from '@react-email/components';
import * as React from 'react';
import { BrandLayout, styles } from './BrandLayout.tsx';

interface OverageWarningEmailProps {
  userEmail: string;
  orgName: string;
  daysUntilSuspension: number;
  overdueValueReais: number; // valor em R$ (ja dividido)
  billingUrl: string; // https://inboxcrm.com.br/reseller/subscription
}

export function OverageWarningEmail({
  userEmail,
  orgName,
  daysUntilSuspension,
  overdueValueReais,
  billingUrl,
}: OverageWarningEmailProps) {
  return (
    <BrandLayout
      preview={`sua assinatura sera suspensa em ${daysUntilSuspension} dias — acao necessaria`}
    >
      <Text
        style={{
          ...styles.mono,
          fontSize: '11px',
          color: '#f59e0b',
          letterSpacing: '0.12em',
          margin: '0 0 8px 0',
        }}
      >
        // aviso · pagamento em atraso
      </Text>
      <Text style={styles.heading}>sua assinatura sera suspensa</Text>

      <Text style={styles.paragraph}>
        detectamos que o pagamento da assinatura <strong style={{ color: '#e4e4e7' }}>{orgName}</strong> esta em atraso.
      </Text>

      <Section
        style={{
          backgroundColor: '#0a0a0f',
          border: '1px solid #27272a',
          borderLeft: '3px solid #f59e0b',
          padding: '16px',
          margin: '24px 0',
        }}
      >
        <Text style={{ ...styles.mono, color: '#e4e4e7', fontSize: '13px', margin: 0 }}>
          suspensao em: <strong style={{ color: '#f59e0b' }}>{daysUntilSuspension} dias</strong>
        </Text>
        <Text style={{ ...styles.mono, color: '#e4e4e7', fontSize: '13px', margin: '4px 0 0 0' }}>
          valor em aberto: <strong style={{ color: '#f59e0b' }}>R$ {overdueValueReais.toFixed(2)}</strong>
        </Text>
      </Section>

      <Text style={styles.paragraph}>
        se voce nao regularizar nos proximos {daysUntilSuspension} dias, sua conta sera
        suspensa e seus clientes finais perderao acesso. voce pode reativar a
        qualquer momento pagando a fatura em aberto no asaas.
      </Text>

      <Section style={{ margin: '32px 0', textAlign: 'center' }}>
        <Button href={billingUrl} style={styles.button}>
          regularizar pagamento →
        </Button>
      </Section>

      <Text style={{ ...styles.mono, marginTop: '16px', fontSize: '11px' }}>
        // email enviado para {userEmail}
      </Text>
    </BrandLayout>
  );
}

export default OverageWarningEmail;
