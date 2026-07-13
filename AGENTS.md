# Repository Guidelines — InboxCRM Community

# Repository Guidelines

## Project Structure & Module Organization
`src/` contains the Vite React app. Use `src/pages/` for route-level screens, `src/components/` for reusable UI and feature modules, `src/hooks/` for data and state hooks, `src/contexts/` for global providers, and `src/integrations/supabase/` for generated client/types. Static assets live in `public/` and `src/assets/`. Backend-facing logic is split across `supabase/functions/` for Edge Functions and `supabase/migrations/` for schema changes. Long-form technical references live in `docs/`, while SQL utilities and one-off investigation scripts live under `scripts/`.

## Build, Test, and Development Commands
Run `npm install` once to restore dependencies. Use `npm run dev` for local development, `npm run build` for a production build, and `npm run build:dev` to build with development mode flags. Run `npm run preview` to inspect the built app locally. Use `npm run lint` before opening a PR; ESLint is the only standardized quality gate wired into `package.json`.

## Coding Style & Naming Conventions
This codebase uses TypeScript with React function components and 2-space indentation. Prefer `PascalCase` for components and pages (`DealDetailSheet.tsx`), `camelCase` for hooks and utilities (`useDeals.ts`, `phoneUtils.ts`), and descriptive SQL filenames with timestamp prefixes in `supabase/migrations/`. Follow existing Tailwind and shadcn/ui patterns instead of introducing parallel styling systems. ESLint is configured in `eslint.config.js`; there is no Prettier config in the repo, so match surrounding formatting when editing.

## Testing Guidelines
There is no single `npm test` entry yet. For now, treat `npm run lint` and `npm run build` as the minimum verification for frontend changes. Playwright and custom `.mjs` smoke scripts exist in the repo root, and automation helpers live in `src/lib/automation/`; use them when touching flows such as inbox, automations, or auth. Name any new test artifacts by feature and scope, for example `smoke-inbox.png` or `automation-worker.test.mjs`.

## Commit & Pull Request Guidelines
Recent history follows Conventional Commit prefixes such as `fix:`, `feat(perf):`, and `docs:`. Keep commits focused and imperative, for example `fix: prevent empty stage drop`. PRs should include a short summary, affected areas, migration or env changes, and screenshots for visible UI updates. If you add or change Supabase migrations or Edge Functions, call that out explicitly in the PR description.

## Security & Configuration Tips
Do not commit secrets or service-role keys. Review `docs/setup/` before changing OAuth, AI, webhook, or deployment flows, and keep Supabase config changes aligned with `supabase/config.toml`.
