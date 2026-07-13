# CLAUDE.md — InboxCRM Community

## Overview

**InboxCRM Community** is an open-source multi-tenant CRM (React + Vite + TypeScript + Supabase) with WhatsApp/Instagram inbox, pipelines, campaigns, visual automations, and AI Hub.

This repository is the **community edition**: no EcoUp SaaS billing/reseller admin, no client-specific B2B ERP modules.

## Commands

```bash
npm install
npm run dev
npm run build
npm run lint
```

Supabase:

```bash
supabase link --project-ref YOUR_REF
supabase functions deploy
```

See `INSTALL.md` for a full standalone install.

## Architecture

- Multi-tenant via `org_id` + PostgreSQL RLS
- `AuthProvider` → `OrganizationProvider` → app (session org must be set before data loads)
- Frontend: React Query for server state
- Backend: Edge Functions in `supabase/functions/`
- Automation catalog: `src/lib/automation/nodeTypes.ts` + executor in `automation-executor`

## Conventions

- TypeScript, 2-space indent, PascalCase components, camelCase hooks
- Do not commit secrets (`.env`, service role, channel tokens)
- Prefer migrations over manual SQL for schema changes
- Feature flags default OFF (`src/lib/featureFlags.ts`)

## Docs

- `README.md` — product overview
- `INSTALL.md` — install from zero
- `docs/getting-started/` — student path
- `docs/architecture/`, `docs/guides/`, `docs/setup/`
