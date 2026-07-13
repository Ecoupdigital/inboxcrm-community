import { Text, Button, Section } from '@react-email/components';
import * as React from 'react';
import { BrandLayout, styles } from './BrandLayout.tsx';

export type KycStatus = 'approved' | 'rejected';
export type KycGroup = 'documentation' | 'commercialInfo' | 'bankAccountInfo';

interface KycStatusEmailProps {
  status: KycStatus;
  group: KycGroup;
  userEmail: string;
  orgName: string;
  rejectReason?: string;
  kycUrl: string; // https://inboxcrm.com.br/reseller/billing/subaccount
}

const GROUP_LABEL: Record<KycGroup, string> = {
  documentation: 'documentos de identificacao',
  commercialInfo: 'dados comerciais',
  bankAccountInfo: 'conta bancaria',
};

export function KycStatusEmail({
  status,
  group,
  userEmail,
  orgName,
  rejectReason,
  kycUrl,
}: KycStatusEmailProps) {
  const isApproved = status === 'approved';
  const accent = isApproved ? '#10b981' : '#ef4444';
  const groupLabel = GROUP_LABEL[group];

  return (
    <BrandLayout
      preview={
        isApproved
          ? `seus ${groupLabel} foram aprovados`
          : `seus ${groupLabel} foram rejeitados — acao necessaria`
      }
    >
      <Text
        style={{
          ...styles.mono,
          fontSize: '11px',
          color: accent,
          letterSpacing: '0.12em',
          margin: '0 0 8px 0',
        }}
      >
        // {isApproved ? 'aprovado' : 'rejeitado'} · {groupLabel}
      </Text>
      <Text style={styles.heading}>
        {isApproved ? 'kyc aprovado' : 'kyc rejeitado'}
      </Text>

      {isApproved ? (
        <>
          <Text style={styles.paragraph}>
            seus <strong style={{ color: '#e4e4e7' }}>{groupLabel}</strong> foram
            aprovados pela asaas. sua subconta esta mais proxima de ativar cobrancas.
          </Text>
          <Text style={styles.paragraph}>
            quando todos os 3 grupos (documentos, dados comerciais, conta
            bancaria) estiverem aprovados, a cobranca de clientes sera liberada
            automaticamente em <span style={styles.code}>{orgName}</span>.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.paragraph}>
            seus <strong style={{ color: '#e4e4e7' }}>{groupLabel}</strong> foram
            rejeitados. reenvie os documentos corrigidos pelo painel.
          </Text>
          {rejectReason && (
            <Text
              style={{
                ...styles.mono,
                backgroundColor: '#0a0a0f',
                border: '1px solid #27272a',
                borderLeft: `3px solid ${accent}`,
                padding: '12px',
                margin: '16px 0',
                color: '#e4e4e7',
              }}
            >
              // motivo: {rejectReason}
            </Text>
          )}
        </>
      )}

      <Section style={{ margin: '32px 0', textAlign: 'center' }}>
        <Button href={kycUrl} style={styles.button}>
          {isApproved ? 'ver status completo →' : 'reenviar documentos →'}
        </Button>
      </Section>

      <Text style={{ ...styles.mono, marginTop: '16px', fontSize: '11px' }}>
        // email enviado para {userEmail}
      </Text>
    </BrandLayout>
  );
}

export default KycStatusEmail;
