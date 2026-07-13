/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import {
  Html,
  Head,
  Body,
  Container,
  Section,
  Text,
  Hr,
  Link,
  Preview,
  Font,
} from '@react-email/components';
import * as React from 'react';

interface BrandLayoutProps {
  preview: string;
  children: React.ReactNode;
}

const main = {
  backgroundColor: '#0a0a0f',
  fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  color: '#e4e4e7',
  padding: '40px 0',
  margin: 0,
};

const container = {
  maxWidth: '560px',
  margin: '0 auto',
  padding: '0 24px',
};

const card = {
  backgroundColor: '#111116',
  border: '1px solid #27272a',
  borderRadius: '8px',
  padding: '32px',
};

const brandRow = {
  paddingBottom: '24px',
  borderBottom: '1px solid #27272a',
  marginBottom: '24px',
};

const brandText = {
  fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
  fontSize: '14px',
  color: '#6c47ff',
  textTransform: 'lowercase' as const,
  letterSpacing: '0.12em',
  margin: 0,
};

const footerText = {
  fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
  fontSize: '11px',
  color: '#71717a',
  textTransform: 'lowercase' as const,
  letterSpacing: '0.08em',
  margin: '4px 0',
};

export function BrandLayout({ preview, children }: BrandLayoutProps) {
  return (
    <Html>
      <Head>
        <Font
          fontFamily="Inter"
          fallbackFontFamily="Arial"
          webFont={{
            url: 'https://fonts.gstatic.com/s/inter/v13/UcCO3FwrK3iLTeHuS_fvQtMwCp50KnMa1ZL7.woff2',
            format: 'woff2',
          }}
          fontWeight={400}
          fontStyle="normal"
        />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Section style={card}>
            <Section style={brandRow}>
              <Text style={brandText}>// inboxcrm</Text>
            </Section>
            {children}
            <Hr style={{ borderColor: '#27272a', margin: '32px 0 24px 0' }} />
            <Text style={footerText}>// sent by ecoup.digital</Text>
            <Text style={footerText}>
              duvidas?{' '}
              <Link href="mailto:suporte@ecoup.digital" style={{ color: '#6c47ff' }}>
                suporte@ecoup.digital
              </Link>
            </Text>
            <Text style={{ ...footerText, marginTop: '12px' }}>
              <Link href="https://inboxcrm.com.br" style={{ color: '#71717a' }}>
                inboxcrm.com.br
              </Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

// Estilos exportados pra reutilizar nos filhos
export const styles = {
  heading: {
    fontSize: '24px',
    fontWeight: 600,
    color: '#e4e4e7',
    textTransform: 'lowercase' as const,
    letterSpacing: '-0.02em',
    margin: '0 0 16px 0',
  },
  paragraph: {
    fontSize: '14px',
    lineHeight: '22px',
    color: '#a1a1aa',
    margin: '0 0 12px 0',
  },
  button: {
    backgroundColor: '#6c47ff',
    color: '#ffffff',
    fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
    fontSize: '13px',
    fontWeight: 500,
    textTransform: 'lowercase' as const,
    letterSpacing: '0.06em',
    padding: '12px 24px',
    borderRadius: '6px',
    textDecoration: 'none',
    display: 'inline-block',
  },
  mono: {
    fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
    fontSize: '12px',
    color: '#71717a',
    lineHeight: '18px',
  },
  code: {
    fontFamily: "'JetBrains Mono', 'SF Mono', monospace",
    fontSize: '12px',
    color: '#e4e4e7',
    backgroundColor: '#0a0a0f',
    padding: '2px 6px',
    borderRadius: '4px',
    border: '1px solid #27272a',
  },
};
