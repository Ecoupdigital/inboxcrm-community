# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Running the Application
```bash
npm run dev          # Start development server (http://localhost:5173)
npm run build        # Production build
npm run build:dev    # Development build
npm run preview      # Preview production build locally
npm run lint         # Run ESLint
```

### Supabase Edge Functions
```bash
# Deploy all functions
supabase functions deploy

# Deploy specific function
supabase functions deploy uazapi-webhook
supabase functions deploy uazapi-send
supabase functions deploy campaigns-process
supabase functions deploy create-user

# Link to Supabase project
supabase link --project-ref <project-ref>

# Push database migrations
supabase db push
```

## Architecture Overview

### Multi-tenant System
- **Organization Isolation**: All data is scoped by `org_id` with Row Level Security (RLS) in PostgreSQL
- **User Memberships**: Users belong to organizations via `memberships_crmecoup` table
- **Permissions**: RBAC system with roles (Owner, Administrator, Agent, Viewer) and custom permissions
- **Context Providers**: `AuthContext` and `PermissionsContext` manage authentication and authorization

### Core Domain Structure

**Inbox (Unified Communication)**
- Multi-channel messaging (WhatsApp, Instagram, Email, WebChat)
- Real-time message updates via Supabase subscriptions
- Audio recording and media support
- Conversation assignment and filtering
- Customer profiles with interaction history

**CRM Pipeline**
- Kanban board with drag-and-drop (@dnd-kit)
- Pipeline stages and deals management
- Automated rules based on tags and intents
- Deal progression tracking
- Stage-based filtering and reporting

**Campaigns**
- Message broadcasting with filters (custom contacts, deals by stage/pipeline)
- UazAPI integration for WhatsApp campaigns
- Scheduled and immediate sending
- Message templates with media support
- Campaign statistics and tracking

**Contacts**
- Unified contact database
- Phone-based deduplication
- Conversation and deal history
- Custom attributes support

**Channels**
- Integration management (currently UazAPI for WhatsApp)
- Webhook configuration
- Channel status monitoring
- Multi-instance support

### Data Flow Patterns

**Real-time Updates**
```typescript
// Pattern used throughout the app
useEffect(() => {
  const channel = supabase
    .channel('table_changes')
    .on('postgres_changes',
      { event: '*', schema: 'public', table: 'table_name' },
      (payload) => { /* handle update */ }
    )
    .subscribe();

  return () => { supabase.removeChannel(channel); };
}, []);
```

**Custom Hooks Pattern**
- Business logic is encapsulated in custom hooks (`src/hooks/`)
- Each domain has dedicated hooks: `useConversations`, `useCampaigns`, `useDeals`, etc.
- Hooks handle data fetching, mutations, and subscriptions
- State management via React useState/useEffect (no global state library)

**Form Handling**
- React Hook Form + Zod validation
- Type-safe schemas in component files
- Consistent error handling and user feedback via `useToast`

### Edge Functions Architecture

**uazapi-webhook** (`supabase/functions/uazapi-webhook/`)
- Receives webhooks from UazAPI (WhatsApp)
- Processes incoming messages, status updates, and media
- Creates/updates conversations and messages in database
- Handles message acknowledgment and read receipts

**uazapi-send** (`supabase/functions/uazapi-send/`)
- Sends messages via UazAPI
- Supports text, media (image, video, audio, document)
- Error handling and retry logic
- Message status tracking

**campaigns-process** (`supabase/functions/campaigns-process/`)
- Processes campaign execution
- Creates campaign messages based on filters
- Schedules message delivery with delays
- Updates campaign statistics

**create-user** (`supabase/functions/create-user/`)
- User creation with organization assignment
- Initial permissions setup

### Important Technical Details

**TypeScript Configuration**
- Strict mode is **disabled** (`noImplicitAny: false`, `strictNullChecks: false`)
- Path alias configured: `@/*` maps to `./src/*`
- When working with types, expect looser type checking

**Database Patterns**
- Table naming: `<entity>_crmecoup` (e.g., `contacts_crmecoup`, `deals_crmecoup`)
- All tables have `org_id` for multi-tenancy (except system tables)
- JSON columns used for flexible configs: `filter_config`, `attributes_json`, `config`
- Use type assertions when querying: `.from('table_name' as any)` is common pattern

**Component Organization**
```
src/components/
├── campaigns/     # Campaign creation and management
├── channels/      # Channel configuration
├── contacts/      # Contact management
├── crm/          # Pipeline, deals, stages
├── inbox/        # Chat interface, conversations
├── layout/       # App shell, sidebar, navigation
├── settings/     # User management, roles, permissions
└── ui/           # shadcn/ui components
```

**State Management Approach**
- No Redux/Zustand - uses React built-in state
- TanStack Query is installed but **underutilized** (consider migrating manual fetching)
- Manual caching with timestamps in some hooks (can be improved)
- Real-time subscriptions via Supabase channels

**Permission Checking**
```typescript
// Frontend pattern
const { hasPermission } = usePermissions();
if (hasPermission('deals.create')) { /* show UI */ }

// Component guard
<PermissionGuard permission="settings.users">
  <UserManagement />
</PermissionGuard>
```

**Campaign Filters System**
- `custom`: List of phone numbers (`custom_phones` array)
- `deals`: Filter by pipeline + stages or specific deal IDs
- Contact creation happens automatically for custom phone numbers
- Total contact count calculated dynamically based on filters

### Known Technical Debt
- Console logs should be removed from production code (230+ instances)
- Large components need splitting (ChatArea.tsx ~992 lines, CampaignForm.tsx ~1106 lines)
- Missing useEffect dependencies in several hooks
- Type assertions (`as any`) used heavily to bypass TypeScript errors
- Manual data fetching could be replaced with TanStack Query
- N+1 query issues in campaign contact counting

### Integration Points

**UazAPI (WhatsApp)**
- Configuration stored in `channels_crmecoup` table with JSON config
- Webhook URL: `<supabase-url>/functions/v1/uazapi-webhook`
- Send endpoint: Uses `uazapi-send` Edge Function
- Phone format: Brazilian format with country code (+55)

**Supabase Services Used**
- Authentication (JWT-based)
- PostgreSQL with RLS policies
- Real-time subscriptions
- Storage (for media files)
- Edge Functions (Deno runtime)

## Development Guidelines

### When Adding New Features
1. Check permissions requirements and add to `PermissionsContext` if needed
2. Ensure multi-tenant isolation (always filter by `org_id`)
3. Add real-time subscriptions if data changes frequently
4. Use existing custom hooks pattern for business logic
5. Follow component organization by domain

### When Working with Database
- Always consider RLS policies
- Use `.single()` for single row queries
- Handle errors gracefully with try/catch
- Use type assertions for Supabase queries: `as any` or `as unknown as Type`

### When Debugging
- Check browser console for Supabase errors
- Verify user has correct permissions
- Check `org_id` is properly set in queries
- Review Edge Function logs in Supabase dashboard
- Use Supabase Studio for database inspection
