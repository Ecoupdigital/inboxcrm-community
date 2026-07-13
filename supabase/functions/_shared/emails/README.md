# Shared Email Templates (React Email)

Templates compartilhados usados por Edge Functions via `../resend-client.ts`.

## Templates

| Template | Usado em | Trigger |
|----------|----------|---------|
| `MagicLinkEmail.tsx` | `reseller-signup` / `asaas-webhook` (Fase 23-02) | Primeiro acesso apos pagamento reseller |
| `KycStatusEmail.tsx` | `asaas-subaccount-webhook` (Fase 23-05) | Eventos `ACCOUNT_STATUS_DOCUMENT_APPROVED` / `_REJECTED` |
| `OverageWarningEmail.tsx` | cron `recalculate_reseller_subscriptions` (Fase 23-06) | 3 dias antes de `suspend_overdue_resellers()` |

## Uso

```typescript
import { sendEmail } from '../_shared/resend-client.ts';
import { MagicLinkEmail } from '../_shared/emails/MagicLinkEmail.tsx';

await sendEmail({
  to: 'user@example.com',
  subject: 'seu acesso ao inboxcrm',
  react: MagicLinkEmail({
    loginUrl: 'https://inboxcrm.com.br/auth/accept?token=...',
    userEmail: 'user@example.com',
    planName: 'starter',
  }),
});
```

`sendEmail` usa `renderAsync` de `@react-email/render` pra compilar TSX em HTML inline-styled + POST pra `https://api.resend.com/emails` com `Authorization: Bearer ${RESEND_API_KEY}`.

## Configuracao

- **Dominio verificado:** `ecoup.digital` (SPF/DKIM/DMARC ativos em https://resend.com/domains)
- **From default:** `ecoup <no-reply@ecoup.digital>` (pode ser sobrescrito via `from` opt)
- **Links nos templates:** `https://inboxcrm.com.br`
- **Secret:** `RESEND_API_KEY` via `supabase secrets set RESEND_API_KEY=re_...`

## Brand

Dark IDE palette consistente com UI:

| Token | Hex |
|-------|-----|
| Void bg | `#0a0a0f` |
| Card bg | `#111116` |
| Electric Violet | `#6c47ff` |
| Foreground | `#e4e4e7` |
| Muted | `#71717a` |
| Border | `#27272a` |
| Success | `#10b981` |
| Warning | `#f59e0b` |
| Destructive | `#ef4444` |

Fonts: Inter (via `<Font>` do React Email com fallback Arial) + JetBrains Mono pra valores/code.

## Deno Config

Em cada Edge Function que importa um template, inclua `deno.json` com:

```json
{
  "imports": {
    "react": "npm:react@18.3.1",
    "@react-email/components": "npm:@react-email/components@0.0.25",
    "@react-email/render": "npm:@react-email/render@0.0.12"
  },
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "react"
  }
}
```

## Smoketest

```bash
node tests/emails/test-resend-send.mjs
```

Chama `email-smoketest` Edge Function pra cada um dos 4 templates (`magic_link`, `kyc_approved`, `kyc_rejected`, `overage`) e valida que o Resend retornou id.
