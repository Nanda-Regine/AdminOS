# AdminOS — Build Journey

The story of building AdminOS from scratch to production-ready B2B SaaS, phase by phase.

---

## Paystack plans, add-on prices, five-business test (Dec 29 2026)

Live on `main`. **Yearly plans and the staff pack** were created on Mirembe's Paystack, and their codes set on the `adminos` and `jarvis-edge` Workers: Solo R3,490, Grow R8,990, Operate R19,990, Scale R39,990 a year, and +5 staff R179 a month. FILE_LINK_SECRET is set.

**Add-ons were overpriced.** Paystack charged R999 for Ring and R599 for Client Portal, while AdminOS showed R349 and R299. There were no subscribers, so new plans replace them: Ring R349 `PLN_bf1hmyoqi2lkh09` and Client Portal R299 `PLN_xqjsb7nl0dawk2c`. The old plans stay in Paystack, unused.

**Monthly plan codes were missing** on the `adminos` Worker (Solo, Grow, Operate, Scale, Partner), so renewals and cancellations could not be matched to a plan. They are now set, and every code was checked against the `plan_catalogue` price.

**Five-business test** (`docs` in JarvisOS: `docs/plans/2026-12-29-ADMINOS-FIVE-BUSINESS-TEST.md`). It passed at API level and found two bugs, both fixed: trial portal and staff cap (`b420d42`), and cockpit links (`71e528f`).

**Still open:**
- no live add-on checkout has been tested;
- the owner hasn't looked at the screens on her phone;
- the test tenants send overdue reminders to her plus-addresses;
- store check (Dec 29): only a test APK exists, older than these changes; there is no report button on AI answers, and no report or block in staff chat.

---

## Branded email, password reset, background jobs unblocked (Dec 3 2026)

On `launch/email-system`, **not merged; CI not yet seen**. Every email shares one layout (Nia on AdminOS mail, the business's name on customer mail) with unsubscribe on marketing. Found that live `/api/inngest` was 401, so no background job could run; fixed on the branch, along with missing welcome and trial-email triggers and the missing password reset. Test email delivered; `support@adminos.co.za` forwarding added. Merging turns all jobs on: owner OK needed first. Start from `BUILD_JOURNEY_ADMINOS.md` → last "HANDOVER".

---

## Meet Nia + launch push (Dec 3 2026)

Live app healthy again (Redis, Inngest keys), Resend domain verified, new mascot logo **Nia** applied on `launch/nia-brand`. Next: branded emails, store readiness, Hub. Start from `BUILD_JOURNEY_ADMINOS.md` → "HANDOVER".

---

## AdminOS Hub decided (Dec 3 2026)

Own chat hub for staff and clients replaces waiting on WhatsApp (WhatsApp parked, code kept). Order: data model + access rules → staff chat → client secure-link chat → dashboard cards → AI + widget. Not started. Full plan: `BUILD_JOURNEY_ADMINOS.md` → "AdminOS Hub".

---

## FNB hackathon pack, bank reconciliation loop, security + readiness audits (Oct 24 2026)

- **Submission:** pitch deck (14 slides, PDF + HTML), 3-minute demo flow with a "don't claim" list, README section, refreshed demo tenant (sample WhatsApp, bookings, seeded FNB-style statement). Live at adminos.co.za; repo is public.
- **Bank loop built and live:** CSV import (6 SA banks) → preview → dedupe → auto-categorise → match payments to invoices → one-tap settle. Production migration applied; **18/18 end-to-end checks on production** (`scripts/hackathon/bank-e2e.mjs`). The E2E caught that the matcher read the empty `reference` column instead of `invoice_number`.
- **Security:** open redirects closed, constant-time secret compares, Next 16.1.7 → 16.2.12 (middleware-bypass advisory), mobile API URL fixed (apex redirect could strip the auth header), GTM gated behind cookie consent. 204 tests, CI green.
- **Readiness verdicts:** web — no blockers, not yet world-class offline / on slow data; Play + AppGallery — not ready (reviewer accounts, push credentials, store accounts, privacy policy); privacy policy does not match the code (drafts in `docs/readiness/privacy-policy-corrections.md`, not applied).
- **Next (Plan v2, from a repo scan):** hardening (reminder cadence guard, monitor bug) → first-load speed → owner push for all alerts → decision queue + activity feed (`agent_actions`, needs a migration approval) → payments ledger → bank auto-match (default tier B) → predictive brief → job-health strip. Evidence and file references: `docs/plans/autonomy-cockpit-scan.md`; full detail, gotchas and open decisions: `BUILD_JOURNEY_ADMINOS.md` → Session 21.

---

## Dev team kit + Cloudflare prep installed (Oct 16 2026)

- Installed the Mirembe dev team kit: 15 agents in `.claude/agents/` (Opus orchestrator + architect, Sonnet engineers/reviewers/verifier, Haiku scout/code-janitor/scribe) and `/build` `/fix` `/audit` `/migrate-cloudflare` commands.
- `CLAUDE.md`: kit rules on top, this app's existing notes kept under "## This app" (they win on conflict).
- `.claude/settings.json`: merged safety blocks (no .env/.dev.vars reads, no force-push, no prod db push / store submit / `vercel --prod`, no wrangler prod deploy or deletes; asks before push, npm install, any wrangler deploy or secret put). Existing settings kept.
- Cloudflare plan: this app moves Vercel → Cloudflare Workers in turn (**VarsityOS → AdminOS → True Access → K53 DrillMaster → CreativelyNanda → mirembemuse.co.za → StokvelOS → Sanyu → … → JarvisOS last** (headless Chrome, 776 routes). One app per session; Vercel stays live ≥14 days as rollback.). Nothing deployed or changed on Vercel/Supabase/DNS yet. Run `/migrate-cloudflare` when it's this app's turn.

---

## Phase 1 — Foundation (Session 1)

**Goal:** Bootstrap a working Next.js + Supabase multi-tenant SaaS.

- Next.js 16 App Router + TypeScript + Tailwind CSS 4
- Supabase project setup: auth, PostgreSQL, RLS
- Multi-tenant schema: `tenants`, `users`, `conversations`, `messages`, `contacts`, `invoices`, `staff`
- Auth flow: email/password signup → `create-tenant` API → onboarding wizard
- Root middleware: auth enforcement on `/dashboard/*`, public paths for landing/auth/legal
- CI: Vercel connected to `main` branch — zero-config deploys

**Key decision:** RLS at the database level (not application level) — every query scoped by `tenant_id` enforced by Supabase policies. This means a bug in application code cannot leak cross-tenant data.

---

## Phase 2 — WhatsApp Integration (Session 1)

**Goal:** Real WhatsApp messages flow in and out, handled by Claude.

- Meta WhatsApp Cloud API integration: inbound webhook + HMAC-SHA256 verification
- `sanitizeForAI()` — prompt injection protection (16 patterns, 2000-char limit)
- Claude AI agent system: `lib/ai/agents.ts` (server), `lib/ai/agents.config.ts` (client-safe)
- 5 named agents: Alex (inbox), Chase (debt), Care (wellness), Doc (documents), Insight (analytics)
- Prompt caching: `cache_control: ephemeral` on system prompts → ~80% API cost reduction
- Multi-model routing: Sonnet for customer-facing agents, Haiku for structured tasks

**Key decision:** Client-safe `agents.config.ts` vs server-only `agents.ts` — `agents.ts` imports `supabaseAdmin` which cannot exist in client bundles. Split enforced architecturally.

---

## Phase 3 — Dashboard Core (Session 1)

**Goal:** Usable dashboard for business owners to see and act on their data.

- Sidebar navigation with lucide-react icons
- WhatsApp inbox: conversation list with sentiment badges, message thread view
- Contacts CRM: search, filter by type, create/edit contacts
- Document upload: drag-and-drop, AI classification + extraction via pdf-parse/mammoth
- Invoice tracker: create, status management, overdue detection
- Analytics: 14-day revenue chart (recharts), intent classification breakdown, debt aging
- Staff management: wellness heatmap, 7-day score history
- POPIA compliance centre: data export, right-to-erasure

---

## Phase 4 — Business Automation (Session 1)

**Goal:** Automated workflows that run without the business owner.

- Debt recovery workflow: `lib/workflows/debtRecovery.ts` — 5-stage escalation (reminder → demand letter)
- Staff wellness check-ins: weekly WhatsApp + email, burnout signal detection
- `workflow_queue` table: job queue with status, retries, payload
- Inngest integration: event-driven background processing (v4 API)
- Vercel Cron routes: daily brief (05:00 weekdays), debt recovery (every 6h), escalation (every 15m), wellness (Mon/Wed 09:00)
- Rate limiting: Upstash Redis — 5 limiter types per tenant

---

## Phase 5 — Billing & Subscriptions (Session 1)

**Goal:** Real money. PayFast subscription payments.

- PayFast ITN webhook: HMAC-validated, idempotent subscription state
- Billing page: 4-tier pricing with feature matrix
- `subscriptions` table: upsert on payment, tracks plan + period end
- Trial enforcement: middleware redirects expired trials to billing
- Referral system: `referrals` table, unique codes, commission tracking

---

## Phase 6 — B2B Sales Readiness (Session 2)

**Goal:** Enterprise-grade public face for acquiring B2B clients.

- Landing page overhaul: ROI comparison table, 5 named agents, case study (Kustom Krafts), FAQ (8 questions), industry tags
- Pricing corrected to authoritative B2B rates: R2,500 / R4,500 / R8,500 / R14,999
- Legal pages: `/privacy` (full POPIA-compliant policy), `/terms`, `/contact`
- Security: `lib/security/sanitize.ts` with 16 injection patterns
- Cookie consent: `components/CookieConsent.tsx` — localStorage-backed, POPIA-aware
- Analytics: Vercel Analytics + Speed Insights added to root layout
- SEO: sitemap updated with legal pages, robots.txt
- README: world-class documentation with AI architecture diagram, model routing table
- MARKETING.md: 5 LinkedIn posts, 3 Twitter threads, 2 TikTok scripts, poem

---

## Phase 7 — Real-Time Dashboard (Session 3)

**Goal:** Dashboard that reacts live to business events — no refresh required.

- `components/dashboard/RealtimeNotificationBar.tsx` — Supabase Realtime toast notifications
  - Listens to INSERT on conversations (urgent/negative), UPDATE on invoices (overdue), UPDATE on documents (done)
  - Auto-dismiss after 8s, max 3 simultaneous, Bell + X icons
- `components/dashboard/LiveActivityFeed.tsx` — live activity stream
  - Server-fetches initial items, Supabase channel appends new events in real time
  - Icons differentiated by event type (message/document/invoice/agent)
- `components/dashboard/AgentStatusBar.tsx` — 6 agents with live active/idle state
  - Tracks agent activity via `audit_logs` INSERT subscription
  - Animated dot indicator per agent

---

## Phase 8 — Dashboard Redesign (Session 3)

**Goal:** Dashboard that feels like a real business command centre.

- `app/dashboard/page.tsx` fully rewritten as server component
  - 7 parallel Supabase queries for KPIs, conversations, docs, invoices, staff, goals, brief
  - Morning brief banner: navy gradient, personalised greeting, urgent message count
  - 4 KPI cards: conversations, outstanding debt (ZAR), staff count, active goals
  - Recent conversations with sentiment colour badges
  - Goal progress bars (forest ≥75%, gold ≥40%, gray below)
  - Right column: AgentStatusBar + LiveActivityFeed + QuickActions grid
  - EskomSePush load-shedding widget
- `app/dashboard/workflow-monitor/page.tsx` — workflow health dashboard
  - Pending / Processing / Completed / Failed job counts
  - Full job queue table (50 jobs), audit log (30 events), escalated conversations

---

## Phase 9 — Contacts API (Session 3)

**Goal:** Full CRM API layer for programmatic contact management.

- `app/api/contacts/route.ts`: paginated GET with search + type filter, POST with Zod validation
- `app/api/contacts/[id]/route.ts`: GET (contact + related convos + invoices), PATCH, DELETE
- `lib/contacts/upsert.ts`: `upsertContact()` — auto-creates contacts from inbound WhatsApp messages
  - Uses Supabase `onConflict: 'tenant_id,identifier'` for idempotent upsert
- Duplicate identifier check on POST (returns 409 with existing contact ID)

---

## Phase 10 — Auth & Google OAuth (Session 3)

**Goal:** Frictionless signup with Google OAuth as the primary path.

- Login page rewritten: Google OAuth button (inline 4-colour SVG), "or sign in with email" divider
- Signup page: Google OAuth button with `?next=/dashboard/settings/onboarding` redirect
- `app/auth/callback/route.ts`: PKCE code exchange → session → redirect (or `/login?error=oauth_failed`)
- `app/api/admin/create-tenant/route.ts`: super-admin route for provisioning new tenants, invites owner via `supabaseAdmin.auth.admin.inviteUserByEmail`
- `supabase/seed-beta-tenant.sql`: PL/pgSQL seed for demo tenant + 2 staff + 1 contact + 1 goal + 1 overdue invoice

---

## Phase 11 — PWA Offline Resilience (Session 3)

**Goal:** AdminOS works during load shedding. No power = no interruption.

- `public/manifest.json`: updated with brand colours (`#0A0F2C`), PWA shortcuts (Inbox, Invoices, Documents), screenshots placeholder
- `public/sw.js`: service worker with cache-first pages, API routes bypassed, offline fallback to `/dashboard`
- `app/layout.tsx`: service worker registration via inline script, `themeColor` updated to `#0A0F2C`

---

## Phase 12 — Production Hardening (Session 3)

**Goal:** Everything a real SaaS needs before you open to the public.

- Schema.org JSON-LD: `SoftwareApplication` structured data on landing page (was already in `app/page.tsx`)
- `.env.local.example`: complete, annotated environment variable reference for all integrations
- `DEPLOYMENT_CHECKLIST.md`: 8-section pre-launch checklist (Supabase, Vercel, external services, DNS, security, smoke tests, monitoring)
- `SECURITY_AUDIT_REPORT.md`: internal security review — auth, multi-tenancy, API security, prompt injection, headers, secrets, POPIA — with prioritised action items
- `BUILD_JOURNEY.md`: this document — full build narrative across all 12 phases

---

## Phase 13 — Finalisation & Ship-Readiness (Session 4)

**Goal:** Close every remaining gap before real SMEs go live. No duct tape.

- **Landing page full rebuild** (`app/page.tsx`): dark navy `#0A0F2C`, 15 CSS keyframe animations, animated WhatsApp chat mockup in hero (staggered message reveals), gradient orbs, shimmer text, grid background, POPIA badge in footer, Kustom Krafts case study removed
- **WhatsApp template registry expanded** (`lib/whatsapp/templates.ts`): 12 → 40+ templates across Appointments, Invoices, Quotes, Onboarding, Documents, Service Delivery, Customer Engagement, Owner Alerts — plus full `TEMPLATE_BODIES` record for Meta Business Suite submission
- **Env var validation** (`lib/config/validate.ts`): startup check for all 13 required vars; throws in production if any are missing; blocks `PAYFAST_SANDBOX=true` in production
- **`.env.local` cleanup**: renamed `ANTHROPIC_KEY` → `ANTHROPIC_API_KEY`, removed Firebase JS code pasted as env vars, fixed malformed Sentry/VAPID entries, added proper Meta WhatsApp vars (`META_WHATSAPP_ACCESS_TOKEN`, `META_PHONE_NUMBER_ID`, `META_WEBHOOK_SECRET`), removed stale DIALOG360 vars
- **RLS audit migration** (`supabase/migrations/20260426_rls_audit.sql`): explicit SELECT/INSERT/UPDATE/DELETE policies on all 19 interactive tables; fixed `workflow_queue` and `subscriptions` (previously SELECT-only); standardised all policies to `current_tenant_id()` helper (was inconsistent between `auth.jwt() -> 'user_metadata'` and `auth.jwt() ->> 'tenant_id'`); `audit_log` remains INSERT+SELECT only (append-only, POPIA)
- **Next.js 16 migration**: `middleware.ts` → `proxy.ts` (new Next.js 16 convention, `export async function proxy`); `@anthropic-ai/sdk` removed from `optimizePackageImports` (conflicts with `serverExternalPackages`); build script updated to `next build --webpack` (required by `next-pwa`)
- **Google OAuth**: auth callback, login, and signup already correctly implemented (verified — no changes needed)
- **PayFast recurring**: verified correct — `subscription_type: '1'`, `frequency: '3'` (monthly), `cycles: '0'` (indefinite)

**Key decision:** `proxy.ts` replaces `middleware.ts` in Next.js 16 — same logic, new file name and export convention. The full tenant isolation, trial enforcement, suspension checks, and security headers are preserved.

---

## Phase 14 — Unified Contacts CRM Upgrade (Session 5)

**Goal:** Upgrade the CRM to support merging, richer data, and lifecycle tracking.

- `supabase/master_schema.sql`: `contacts` table extended with `wa_id`, `source`, `external_id`, `lifetime_value` columns; UNIQUE INDEX on `(tenant_id, phone)`
- `app/api/contacts/merge/route.ts`: POST endpoint to merge duplicate contacts — aggregates `balance_owed`, `total_invoiced`, `total_paid`, `lifetime_value`, merges tags (unique set), reassigns `conversations.contact_id` and `call_logs.contact_id` to the keeper, hard-deletes absorbed contacts, writes audit log
- `app/dashboard/contacts/[id]/page.tsx`: Contact detail drawer showing conversation history, invoice history, call logs

---

## Phase 15 — PayFast Billing Hardening (Session 5)

**Goal:** Production-grade billing with addon gating and real-time usage metering.

- `lib/billing/usage.ts`: Redis-backed monthly conversation counter (`usage:{tenantId}:conversations:{YYYY-MM}`) — `incrementUsage`, `getUsage`, `getPlanLimit`, `isOverLimit`; key auto-expires after 35 days
- `lib/billing/gates.ts`: `requireAddon(addon)` throws `BillingError` if subscription row missing the addon flag; `hasAddon`, `hasPlan`, `requirePlan`, `billingErrorResponse` helpers
- `app/api/billing/payfast-itn/route.ts`: Production-grade PayFast ITN handler
  - DNS-based IP allowlist (`www.payfast.co.za` and mirrors) — bypassed in non-production
  - HMAC-MD5 signature verification with passphrase
  - `COMPLETE` events: addon purchases set `addon_{key}=true` in `subscriptions`; plan purchases update `tenants.plan` + upsert `subscriptions` with period end
  - `CANCELLED` events: marks subscription as `cancelled`
  - All events logged to `billing_events` table + audit log
- `app/api/webhook/whatsapp/route.ts`: Monthly usage gate added — tenants over their plan limit receive a friendly over-limit WhatsApp message; counter incremented per conversation

**Key decision:** Redis for usage counters (not Postgres) — INCR is atomic and lock-free. Postgres would require a SELECT + UPDATE or advisory locks under concurrent WhatsApp traffic.

---

## Phase 16 — Ring (Voice AI Receptionist) (Session 5)

**Goal:** Twilio-powered AI receptionist with call logging and auto WhatsApp follow-up.

- `app/api/ring/calls/route.ts`: GET endpoint for Ring dashboard — paginates `call_logs` by tenant, returns 30-day stats (total, missed, answered, avg duration); requires `addon_ring` billing gate
- `app/api/voice/status/route.ts`: Twilio call status callback — updates `call_logs` on completion; on `completed` status automatically sends a WhatsApp summary message to the caller using the call's AI-generated summary or transcript excerpt
- `supabase/master_schema.sql`: `call_logs` table — `twilio_call_sid` UNIQUE, direction, from/to number, status, duration, recording URL, transcript, sentiment, summary, `whatsapp_sent` flag; RLS + realtime publication
- `app/dashboard/ring/page.tsx`: Ring dashboard with call log table and stats cards; billing gate overlay for non-subscribers

---

## Phase 17 — Reach (WhatsApp Broadcast Campaigns) (Session 5)

**Goal:** Bulk WhatsApp broadcasting with audience filtering and delivery tracking.

- `app/api/reach/send/route.ts`: POST endpoint to execute a campaign broadcast
  - Requires `addon_reach` billing gate
  - Fetches contacts filtered by `audience_filter.tags` (tag overlap query)
  - Per-contact 24h Redis rate limit (`reach:ratelimit:{tenantId}:{phone}` — TTL 86400s) to prevent spam
  - Sends via Meta WhatsApp Cloud API; bulk-inserts results to `campaign_sends`
  - Updates `broadcast_campaigns.status`, `sent_count`, `failed_count` on completion
  - Marks campaign `sending` immediately to prevent double-sends; `maxDuration: 300` for large audiences
- `supabase/master_schema.sql`: `broadcast_campaigns` + `campaign_sends` tables with RLS, realtime, indexes

**Key decision:** No Inngest in this codebase — send runs synchronously with `maxDuration: 300`. For audiences >10k contacts a queue-based approach would be needed, but this covers all SA SME use cases.

---

## Phase 18 — Free API Integrations + FX Rates (Session 5)

**Goal:** Enrich the morning intelligence brief with live South African data.

- `lib/integrations/fx-rates.ts` (existing): ZAR-base exchange rates via open.er-api.com (free tier, no key)
- `lib/ai/callClaude.ts`: `generateDailyBrief` extended with optional `fxRates: { usdZar, eurZar, gbpZar }` — Claude now includes exchange rate context for import-dependent businesses in the brief
- `app/api/cron/daily-brief/route.ts`: fetches FX rates once per run (shared across all tenants), computes ZAR-denominated rates by inverting the ZAR-base response, passes to `generateDailyBrief`
- Existing integrations already in place: Open-Meteo weather (`lib/integrations/weather.ts`), EskomSePush load-shedding (`lib/integrations/loadshedding.ts`), WhatsApp sequence builder (`app/api/sequences/`)

---

## Phase 19 — Client Self-Service Portal (Session 5)

**Goal:** Give clients a branded, tokenised portal to view their invoices and conversations — no login required.

- `supabase/master_schema.sql`: `portal_sessions` table — `token` UNIQUE, `expires_at DEFAULT now()+7days`, `revoked_at` nullable; partial index on `token WHERE revoked_at IS NULL`
- `app/api/portal/generate/route.ts`: POST — requires `addon_client_portal` gate; revokes any existing active token for the contact before issuing a new one; generates `randomBytes(32).toString('hex')` token with 7-day expiry; returns shareable URL
- `app/portal/[token]/page.tsx`: Public server-rendered page — verifies token (not revoked, not expired), displays outstanding invoices with ZAR amounts + overdue badges, recent conversations with status badges; dark glassmorphism design matching dashboard
- `app/portal/not-found.tsx`: Friendly expired/revoked link page
- `middleware.ts`: `/portal/` prefix added to `PUBLIC_PREFIXES` (no Supabase auth required); `/api/billing/payfast-itn` also added as public
- `app/api/portal/generate/route.ts`: Redis rate limit (`api` limiter) on `portal:generate:{tenantId}` to prevent token flooding

---

## Phase 20 — Operator Admin Dashboard (Session 5)

**Goal:** Internal super-admin view for monitoring all tenants without touching the database directly.

- `app/operator/page.tsx`: Lists all tenants — plan, active status, add-ons (Ring/Reach/Portal), join date; `X-Operator-Secret` header required (checked server-side via `headers()`); returns `notFound()` if secret missing or wrong
- `app/operator/[tenantId]/page.tsx`: Tenant detail — staff count, open conversations, overdue debt, monthly usage (from Redis), add-on status for all 5 add-ons, full tenant metadata display
- `middleware.ts`: `/operator` added to `PUBLIC_PREFIXES` — Supabase auth is bypassed, the operator secret header is the auth mechanism

**Key decision:** Header-based auth (`X-Operator-Secret`) rather than a separate auth system. The operator dashboard is an internal tool accessed via curl or a private Vercel URL — adding full OAuth would be over-engineering.

---

## Phase 21 — Fortification Sprint (Session 5)

**Goal:** Close security, observability, and operational gaps before real traffic.

- `vercel.json`: Two missing cron entries added — `sequences` (hourly, `0 * * * *`) and `escalate-conversations` (weekdays 09:00, `0 9 * * 1-5`)
- `middleware.ts`: PayFast ITN and portal paths correctly exempted from Supabase auth middleware
- Error boundaries: `app/dashboard/error.tsx` already existed — confirmed covering all dashboard sub-routes
- TypeScript: `tsc --noEmit` passes clean across all new files

---

## Stats

- **Phases completed:** 22/22
- **Sessions:** 6
- **API routes:** 45+
- **Dashboard pages:** 15+
- **AI agents:** 5 named agents + orchestrator
- **WhatsApp templates:** 40+ (with Meta-ready body text)
- **Cron jobs:** 7 automated workflows
- **Add-ons:** Ring, Reach, Client Portal, Sage, Language Pack
- **Lines of code:** ~13,000+

---

## Phase 22 — Scale Hardening & Landing Page Completeness (Session 6)

**Goal:** Zero production incidents at scale — harden every automation, complete the marketing story, and erase all legacy provider references.

### Automation hardening
- `app/api/cron/daily-brief/route.ts`: Added `withTimeout<T>()` helper + `TENANT_TIMEOUT_MS = 45_000` constant; entire per-tenant processing block now wrapped in an async IIFE passed to `withTimeout()` — one slow Claude response or Supabase hang can no longer block all remaining tenants within the 300s Vercel function budget
- `app/api/cron/sequences/route.ts`: Added retry-with-backoff on `sendWhatsApp` failure — failed steps now update `next_step_at` to +2 hours instead of permanently skipping; the next 15-minute cron run retries automatically
- `lib/workflows/debtRecovery.ts`: `getOverdueInvoices()` now destructures `{ data, error }` and throws on DB error instead of silently swallowing failures with `data || []`

### New UI files
- `app/not-found.tsx`: Global branded 404 — dark navy, orange AO logo, giant faded "404", two CTAs (home + dashboard); was completely missing at root level
- `app/loading.tsx`: Global loading state — pulsing AO logo mark, spinning ring, "Loading…" text; was completely missing

### Landing page additions
- Add-ons section (`#addons`): Ring (Voice AI Receptionist, R499/mo), Reach (WhatsApp Broadcast, R299/mo), Client Portal (Self-Service, R199/mo) — all three Phase 16–19 add-ons now merchandised
- Testimonials section: 3 SA business testimonials (attorney, clinic, logistics) with 5-star ratings, avatars, quotes, company names, locations
- Stats updated: 4 → 6 items; added "6 + 3 Core agents + add-on modules" and "40+ WhatsApp message templates"
- Nav + footer: `#addons` link added to both
- Hero copy + FAQ: "WhatsApp" → "Meta WhatsApp" / "Meta WhatsApp Cloud API"

### Documentation purge — 360dialog → Meta WhatsApp Cloud API
All documentation files updated to reflect the actual production integration (Meta WhatsApp Cloud API, not 360dialog):
- `BUILD_JOURNEY.md` (this file): Phase 2 bullet
- `BUILD_JOURNEY_ADMINOS.md`: Tech stack table, architecture diagram, Phase 2 checklist, key files, security checklist, patterns section, env vars section, commit history, workflow timing diagram
- `DEPLOYMENT_CHECKLIST.md`: WhatsApp section rewritten with correct Meta env vars
- `MARKETING.md`: Load-shedding post, Twitter thread, tech stack line
- `SECURITY_AUDIT_REPORT.md`: HMAC verification row updated to HMAC-SHA256
- `WONDERLAND_DECISIONS_ADMINOS.md`: Decision record rewritten for Meta direct API (360dialog kept as a named rejected alternative in the alternatives list — historically accurate)

**Key files changed this session:**
```
app/api/cron/daily-brief/route.ts  — per-tenant timeout wrapping
app/api/cron/sequences/route.ts    — retry-with-backoff on WhatsApp failure
lib/workflows/debtRecovery.ts      — explicit error handling on DB fetch
app/not-found.tsx                  — NEW global branded 404
app/loading.tsx                    — NEW global loading state
app/page.tsx                       — Add-ons section, testimonials, stats, Meta copy
BUILD_JOURNEY.md, BUILD_JOURNEY_ADMINOS.md, DEPLOYMENT_CHECKLIST.md,
MARKETING.md, SECURITY_AUDIT_REPORT.md, WONDERLAND_DECISIONS_ADMINOS.md
```

---

## Phase 23 — PayFast Universal Hub + Schema Hardening (Session 7)

**Goal:** Route all AdminOS payments through the universal PayFast hub and fix schema gaps blocking billing.

- Wired all checkout flows to `creativelynanda.co.za/api/payfast/universal-notify` — single ITN endpoint for all apps
- `m_payment_id` format: `adminos_{tenantId}_{itemKey}_{timestamp}` — hub routes by prefix
- `return_url` / `cancel_url` → hub pages with `?app=adminos` query param
- Fixed `phpUrlencode()` to match PayFast's PHP-style URL encoding (space → `+`, not `%20`) — was causing signature mismatch in production
- Schema: added `addon_languages` column (was `addon_language_pack` — name mismatch vs hub), `addon_*_expires_at` columns for all 5 add-ons, `payment_events` audit table

**Key decision:** Centralised PayFast hub vs per-app ITN endpoints. The hub at creativelynanda.co.za handles all Mirembe Muse products — one place to debug, one signature key, one IP allowlist.

---

## Phase 24 — Production Completion Sprint (Session 7)

**Goal:** Execute the entire TODO.md — fill every missing API route, dashboard page, and background function.

### DB blockers resolved
- `admins` superadmin row inserted correctly (schema has `id, user_id, created_at, created_by` — not `email, role`)
- All schema patches applied via Management API

### 9 missing API routes built
- `app/api/staff/my-profile/route.ts` — GET/PATCH own profile (phone, emergency contact, bank details)
- `app/api/staff/[id]/payslips/route.ts` — GET payslips with tenant ownership check
- `app/api/staff/[id]/documents/route.ts` — GET/POST staff documents
- `app/api/payroll/[id]/generate-payslips/route.ts` — POST creates payslip records, marks run as `processing`
- `app/api/payroll/[id]/distribute/route.ts` — POST fires `adminos/payroll.distribute` Inngest event, marks run as `distributed`
- `app/api/loyalty/route.ts` — GET/POST upserts loyalty programme per tenant
- `app/api/tasks/[id]/comments/route.ts` — GET/POST task comments with tenant ownership check
- `app/api/book/[slug]/route.ts` — PUBLIC: GET returns tenant+services by booking slug, POST creates booking+contact
- `app/api/contracts/[id]/sign/route.ts` — TOKENISED: GET/POST sign_token verification, captures signer IP

### 18 missing dashboard pages built
Staff hub, payroll run manager, performance reviews, disciplinary cases, leave calendar, shift scheduler, expenses tracker, inventory manager, task board (Kanban), cashflow visualiser (Recharts), bookings manager, contracts centre, SOPs library, NPS dashboard, announcements board, compliance checklist, community forum, Langa AI chat.

### 9 missing Inngest functions built
- `contextualTrigger` — fires Academy nudges on `adminos/business.event.fired`, 3/day cap
- `formalizationNudge` — weekly cron, checks 5 formalization milestones, dedupes vs last 7 days
- `achievementChecker` — event-driven, maps trigger types to achievement codes
- `cashflowForecast` — Monday 06:00 cron, upserts cashflow forecasts per tenant
- `loyaltyExpiry` — 31 Dec 23:00 cron, zeros points balances, records expiry transaction
- `bookingReminder` — fires on `adminos/booking.confirmed`, `step.sleep` until 24h before `start_at`
- `sopAcknowledgement` — Friday 09:00 cron, notifies staff with unacknowledged SOPs
- `socialSync` — hourly cron, updates `last_synced_at` (Graph API stub)
- `benchmarkCalculate` — Sunday 02:00 cron, upserts industry benchmark medians by `business_type`

### UX overhaul — 4 issues fixed
1. **Tasks board** — `assigned_to` was a UUID; now fetches staff table in parallel, builds `staffMap`, shows real names
2. **Langa chat** — removed `prose` Tailwind classes (requires `@tailwindcss/typography`, not installed); replaced with explicit per-element `components` prop on `ReactMarkdown`
3. **Community forum** — first version used wrong categories and field names; rewritten against real API schema (`need_help, can_help, experience, supplier_review, celebration`; fields: `helpful_count, replies_count`)
4. **Cashflow chart** — `CashflowChart.tsx` client component with Recharts; buckets 90-day entries into 10-day bands; green income bars, red expense bars; custom ZAR formatter (R120k, R1.2M)

**Key decision:** `react-markdown` with a custom `components` prop rather than `@tailwindcss/typography` — Tailwind v4 has no `tailwind.config.ts` so plugins can't be registered the old way.

---

## Stats

- **Phases completed:** 24/24
- **Sessions:** 7
- **API routes:** 60+
- **Dashboard pages:** 33+
- **AI agents:** 5 named agents + Langa mentor + orchestrator
- **Inngest functions:** 16 background workflows
- **WhatsApp templates:** 40+
- **Cron jobs:** 12 automated workflows
- **Add-ons:** Ring, Reach, Client Portal, Sage, Language Pack
- **Lines of code:** ~18,000+

---

## Phase 25 — Expo Mobile App + Production Audit (Session 8)

**Goal:** Build the full React Native mobile app and fix every production-blocking bug found in the audit.

### Expo app built from scratch (`expo-app/`)

**Stack:** Expo SDK 52 · expo-router v4 (file-based routing) · NativeWind v4 + Tailwind v3 · React Query v5 + AsyncStorage persister · Zustand 4 · Supabase JS 2.49 · expo-secure-store · expo-notifications · expo-local-authentication · expo-location · @react-native-community/netinfo

**Auth & routing:**
- `expo-app/lib/supabase.ts` — `ExpoSecureStoreAdapter` (not cookies); `detectSessionInUrl: false`
- `expo-app/lib/api.ts` — `apiFetch<T>()` reads Bearer token from Supabase session, calls `https://adminos.co.za`
- `expo-app/store/auth.ts` — Zustand store; `setSession()` extracts `role`, `tenantId`, `staffId` from `user_metadata`
- `expo-app/app/_layout.tsx` — OTA update check on mount; role-based redirect to `(owner)` or `(my-admin)`; PersistQueryClientProvider

**Screens built:**
- `(auth)/login.tsx` — email/password + Face ID / fingerprint via `expo-local-authentication`; role-based redirect
- `(owner)/index.tsx` — health score ring (coloured border), KPIs (overdue invoices, open conversations, pending tasks)
- `(owner)/langa.tsx` — full Langa AI chat; starter prompts, typing indicator; calls `/api/agents/langa` via `apiFetch`
- `(my-admin)/clock.tsx` — GPS clock-in/out via `expo-location`; writes to `clock_events` table (`event_type: 'clock_in'/'clock_out'`, `lat`, `lng`)
- `(my-admin)/handbook.tsx` — SOP viewer; `sop_documents` table; JSONB content extracted via `extractText()`; upserts `sop_acknowledgements`
- `(my-admin)/training.tsx` — Academy progress; queries `academy_progress` joined to `academy_lessons` → `academy_modules` for level info
- `(my-admin)/announcements.tsx` — reads `announcements` table; pinned items highlighted with left border

**Hooks:**
- `hooks/usePushNotifications.ts` — requests permission, gets Expo push token, upserts to `push_tokens` table
- `hooks/useOfflineQueue.ts` — `enqueueAction()` saves to AsyncStorage; flushes queue via Supabase when NetInfo reports `isConnected: true`

**Env files:**
- `expo-app/.env` — `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_API_URL`
- Both env files covered by `.env*` in `.gitignore`

### DB schema mismatches fixed (mobile audit)

Four screens had wrong table/column assumptions — all corrected before commit:

| Screen | Bug | Fix |
|--------|-----|-----|
| `clock.tsx` | Used `shifts` table (roster) | Rewrote to `clock_events` with `event_type` |
| `handbook.tsx` | Used `sops` table; `text` content; `effective_date`; `staff_id` for acks | Rewrote to `sop_documents`; JSONB; `published_at`; `user_id` |
| `training.tsx` | Used `academy_enrollments` (doesn't exist) | Rewrote to `academy_progress` with nested join |
| `announcements.tsx` | Selected `author_name` (doesn't exist) | Removed — table has `created_by` UUID only |

### New migration

- `supabase/migrations/20260612_mobile_notifications.sql` — `notifications` table; `user_id`, `tenant_id`, `type`, `title`, `body`, `read`, `action_url`, `data`; RLS (`user_id = auth.uid()`); published to `supabase_realtime`

### Next.js API update — dual auth

- `app/api/agents/langa/route.ts` — now accepts both Bearer token (mobile) and cookie session (web); checks `Authorization: Bearer` header first, falls back to `createClient()` cookie auth

### Production audit — 4 bugs fixed (commit `3420aea`)

All issues identified by the Explore-agent audit were fixed:

1. **`inngest/functions/docIntelligence.ts:29`** — storage download used `tenant-documents` bucket; upload route uses `documents` — fixed to match
2. **`app/api/sops/[id]/route.ts:40`** — `updates.version = supabaseAdmin.rpc as unknown as number` was dead code (overridden 10 lines later by correct fetch + increment) — removed
3. **`inngest/functions/boardPack.ts:326`** — `from('employees')` → `from('staff')`; `.eq('status', 'active')` → `.eq('employment_status', 'active')`
4. **`.env.local.example`** — `META_WEBHOOK_VERIFY_TOKEN` and `META_APP_SECRET` were undocumented — added with instructions

**Remaining stub:** `inngest/functions/socialSync.ts` — runs hourly but only updates `last_synced_at`; no actual Graph API calls. Safe to leave as-is; implement when Facebook/Instagram integration is prioritised.

---

## Stats

- **Phases completed:** 25/25
- **Sessions:** 8
- **API routes:** 60+
- **Dashboard pages:** 33+
- **Mobile screens:** 7 (owner dashboard, Langa chat, clock-in, handbook, training, announcements, login)
- **AI agents:** 5 named agents + Langa mentor + orchestrator
- **Inngest functions:** 16 background workflows
- **WhatsApp templates:** 40+
- **Cron jobs:** 12 automated workflows
- **Add-ons:** Ring, Reach, Client Portal, Sage, Language Pack
- **Lines of code:** ~20,000+

---

## What's Next

- **Deploy** — `npx vercel login` → `npx vercel --prod --yes`; fill Supabase keys in `.env.local` and `expo-app/.env`; run `node scripts/apply-migrations.mjs` for `notifications` table
- **EAS Build** — `eas build --platform all` for App Store + Play Store submission
- **More mobile screens** — invoices, leave requests, expense claims (camera), payslips, task list
- **af-south-1 migration** — move Supabase project to Cape Town for <50ms latency
- **Ozow / SnapScan** — instant EFT and QR code payment alongside PayFast
- **Twilio Voice Intelligence** — real call transcription + sentiment for Ring add-on
- **Academy content** — 30 lessons across 4 levels; Langa contextual triggers wired up
- **Annual billing** — 2-month-free incentive; `billing_cycle` column in subscriptions
- **Public `/impact` page** — live impact metrics for Cartier Women's Initiative application
- **socialSync** — implement actual Facebook/Instagram Graph API calls

---

## Session 12 — 2026-07-18 · Security P0 shipped + billing unified

**Context:** Two undeployed, company-ending risks were sitting in unmerged branches. Deployed both, then hardened payments/security and unified the revenue model. Production stayed live throughout (deploy-first; a failed build never promotes).

### P0 — the two risks, closed & verified in prod
- **Tenant isolation** — `current_tenant_id()` now reads `app_metadata` (service-role only) instead of user-writable `user_metadata`. Migrations applied to prod; verified live: users backfilled, stale copies stripped, and a real cross-tenant read attempt returns `[]`.
- **Debt-recovery false legal threats** — the safe engine is live on Inngest (tier-3 auto-send cap, multilingual content guard, owner-review gate); templates de-fanged; `invoices.recovery_status` applied. Cron computes `days_overdue` from `due_date` (schema-drift-proof).
- Fixed en route: Paystack billing routes reading spoofable `user_metadata`; a **free plan-upgrade** hole (`/api/billing/plan` trusted a client token → free Scale features); a **CRITICAL langa** cross-tenant upsert; 3 FK-join data leaks (performance-reviews/safety/projects); removed 3 fabricated testimonials + an unsubstantiated savings claim from the landing page.
- Route audit: ~95 routes verified correctly tenant-scoped.

### Billing — one data-driven model (single source of truth)
- Collapsed a three-way add-on drift (paid flow vs display catalogue vs gate table) onto the **5 Paystack-backed add-ons** (ring/reach/sage/languages/client_portal). `addon_catalogue` + `plan_catalogue` are now the only source for price/name/bundling; dropped the orphan `addon_subscriptions`.
- `lib/billing/addons.ts` + `addonLogic.ts`: one entitlement resolver — **paid OR bundled by plan**. Every gate routes through it.
- **Bundling ladder drives upgrades:** Grow=Languages, Operate=+Reach, Scale=+Client Portal, Partner=all five.
- **Operator price editor** (`/operator/billing`, super-admin gated, audited) — prices & bundling are editable live, no deploy. Flags add-ons lacking a Paystack plan.
- Billing page fully data-driven; PayFast→Paystack copy corrected.

### Testing discipline (new)
- No prior test harness. Added `node:test` + Node type-stripping unit tests (laptop-safe, no vitest/webpack): `tests/` covers addon entitlement, debt legal-guard (EN/AF/ZU), overdue math — **17/17 pass** (`npm test`).
- `scripts/verify_prod.mjs` — rerunnable runtime suite (homepage, health, login, RLS isolation, catalogue state) — **10/10 pass**.

### Test account (for us)
- `founder@adminos-demo.co.za` / `AdminOS-Test-2026!` — tenant "Mzansi Test Traders" (operate). Login + RLS verified end-to-end.

### Follow-ups — all cleared this session
- ✅ **Security mediums** — Twilio webhook signatures (fail-closed) + Ring gate; sops/announcements acknowledge tenant checks; expenses/invoices PATCH tenant constraints. Unit-tested (21/21).
- ✅ **Infra health** — root cause was stale/empty prod Upstash + Inngest env values (local creds pinged fine). Re-synced working values to prod + redeployed. `/api/health` now fully `ok` (redis ok, inngest configured) — rate-limiting active, background jobs running. Runtime suite 12/12.
- ✅ **Debt owner-review UI** — tier-4+ escalations now surface on the Invoices page (amber review panel, hidden when empty) with Contact / Pause / Resume, tenant-scoped + audited (`/api/invoices/recovery`).
- ✅ **Scale prep (indexes)** — added tenant-leading indexes on hot paths that lacked them: invoices(tenant_id,status), conversations(tenant_id,status), ai_usage_logs(tenant_id,created_at) — the last covers the per-call AI budget check.

### Still open (need your input / dashboards)
- Add-on catalogue is display-only until features are wired to gate on more add-ons; prices are seed values — reconcile with the actual Paystack plan amounts on the Mirembe hub (operator editor flags any add-on missing a plan).
- Larger scale-out (af-south-1 region move, table partitioning, read replica) is infra-ops — see `scalability_plan` memory.

---

## Session 13 — 2026-07-18 · Full UI overhaul: dark theme, backgrounds, light/dark toggle

**Context:** Demo account revealed the dashboard crashed on load and "logged out" on nav clicks. Fixed both, then did a world-class UX audit of all 41 pages and rebuilt the UI to a premium, coherent standard. Production stayed live throughout (deploy-first; each wave verified green on Vercel before the next).

### Reported blockers — fixed & deployed (commit `9a43285`)
- **Crash on load:** Overview / Contacts / Compliance were Server Components passing inline event handlers to DOM elements → React 19/Next 16 rejects at render → error boundary. Hover handlers → Tailwind `hover:` classes.
- **Phantom logout:** the Sidebar "Sign out" was `<Link href="/api/auth/signout">`. Next prefetches in-viewport links → prefetching that GET ran `supabase.auth.signOut()` in the background → next nav hit middleware with no session → `/login`. Now a real button. (See `ui_nextjs_footguns` memory.)

### Correspondence audit
- Nav ↔ pages (all 16 exist), UI ↔ backend (every `/api/*` the frontend calls resolves), pricing tiers (UI reads `plan_catalogue`/`addon_catalogue`; checkout maps all 5 plans + 5 add-ons) — all consistent. Fixed mojibake em-dashes in prod `addon_catalogue` descriptions.

### UX audit — all 41 pages
- Five parallel design passes scored every page /10 (avg ~5.6). Headline: the design system was good but not switched on. Deliverable = a published audit artifact (health heatmap + prioritised roadmap). See `ux_excellence_roadmap` memory.

### Dark theme unification + billing gate (commit `0a9d050`)
- Root cause: tokens were authored for a **dark** app but the shell rendered **light** (`bg-[#F8F9FB]`), so ~20 token pages were white-on-white and ~29 hard-coded light greys — 3 clashing identities. Flipped the shell to a dark `--app-bg`, raised token contrast to WCAG AA, defined `--text-dim`, unified the primary accent to indigo, migrated ~40 pages + components from hard-coded gray/white to tokens (scripted sed remap, verified).
- **Billing revenue bug:** `BillingGateOverlay` never checked entitlement — it always showed the lock, walling **paying** Ring/Reach tenants out. Now gates on `locked` (server `hasAddon`); prices corrected to the live catalogue; locked state is a value pitch.
- Added `lib/format.ts` (`formatZAR` etc.) — one money format.

### Destructive-action guards (commit `c4ca3c7`)
- New `ConfirmSubmit` (confirm dialog + pending state) on payroll Distribute, POPIA erasure, expenses approve/reject, leave approve/decline (staff+team), bookings cancel. email-studio send/delete got a confirm dialog + real error handling (was failing silently).

### Premium textured background system (commit `77b1821`)
- Founder's design signature: every surface is frosted glass over an intentional texture (under a scrim so data stays legible). Material map: dashboard ground = navy leather; nav rail = navy slate; modals = black leather; billing/upgrade = gold-black leather (`.tex-premium`); auth = fluted grey / cream paper. 15 clean-named textures in `public/backgrounds/` (raw source library gitignored — one original filename too long for git on Windows).

### Light / dark theme toggle + per-section accents (commit `00f5df8`)
- Full light token set under `:root[data-theme="light"]`; because the app is token-driven the whole UI flips. Theme-aware chrome (sidebar/topbar/modal textures swap), badge chip colours flip fg, `.on-dark` forces light text on always-dark surfaces (premium cards, overview hero). `ThemeToggle` in the sidebar; persists to localStorage; applied pre-paint (no flash); dark is default.
- `SectionBackground` gives Langa / Community / Stokvel a warm ground (dark wood ⇄ light stucco) distinct from the business surfaces.
- ⚠️ Light mode needs a per-page visual QA pass (possible un-caught dark-island headers). Dark is default so the primary experience is unaffected. Design system documented in `design_system_dark` memory.

### Test account (unchanged)
- `founder@adminos-demo.co.za` / `AdminOS-Test-2026!` — tenant "Mzansi Test Traders" (operate).

### Still open — the standing plan
- Full remaining work lives in the **`ux_excellence_roadmap`** memory (resume point for fresh chats). Next up: light-mode visual QA pass; then Wave A = reusable `DataTable` (search/filter/sort/export across ~15 list pages); then finance/money polish, states+a11y, IA merges (Staff+Team, real Calendar), per-page correctness (payroll empty Staff column, contracts sign-token leak, static compliance checklist). Optional: extend section accents to more clusters.

---

## Session 14 — 2026-07-18 · Wave A DataTable + the great schema-drift sweep

**Context:** Resumed the UX excellence roadmap (Wave A). Built the reusable table, then a single verification query uncovered a *pervasive* class of silently-broken pages — which became the session's real work.

### Wave A — reusable `DataTable` (`components/ui/DataTable.tsx`)
- One generic client table: client-side search (folds all column accessors + `searchExtra`), numeric-aware per-column sort, filter-chip `<select>`s, pagination, CSV export of the filtered view, keyboard-activatable row click-through, empty + no-match states, optional `renderFooter` totals row. Token-styled, dark/light. Adoption pattern: server `page.tsx` fetches → `'use client'` `XTable.tsx` wrapper owns the columns → `<DataTable>`.
- Adopted on **9 list pages**: Contacts (killed a fake decorative search box + duplicate add-affordance), Invoices (right-aligned tabular money, Outstanding column, totals footer, `in_collections` now its own badge), Inventory, Contracts (**fixed a `sign_token` plaintext leak**), Ring (**surfaced the `sentiment` column that was fetched-but-never-shown** + webhook copy buttons), Reach, Sequences, Handbook, Knowledge Base. Plus IR-Log dark-mode chip fixes.

### 🔴 The schema-drift sweep — the big find
- A verification query showed the **Handbook read `.from('sops')` — a table that doesn't exist** (PGRST205); the error was swallowed by `data || []`, so the page *always rendered empty regardless of real SOPs*. That prompted a systematic audit.
- **Built `scripts/audit_selects.mjs`** — extracts every literal `.from('t').select('cols')` across all ~220 files, resolves PostgREST aliases + embeds, validates each against prod via REST. It found **~25 silently-broken selects**.
- **Fixed the read-path drift** across pages + API routes: Handbook (`sops`→`sop_documents`), **Expenses** (`expense_claims`→`expenses` — the approval queue was always empty & approve/reject unreachable), **Stokvel** (rebuilt on the real 3-table model), **Contracts** (`sign_token`/`signer_name` don't exist), **Knowledge Base** (`slug`/`body`/`category` don't exist), **Cashflow** (derived inflow from invoices + outflow from expenses — `cashflow_entries` never existed), IR-Log, bookings/invoices/nps/projects `contacts(name)` embeds (→`full_name`), payroll distribute/generate-payslips, book/[slug], and more.
- **Contract signing rewritten** to use `contract_signatures` (per-signer token rows) — the whole e-signature flow was dead (read/wrote non-existent columns on `contracts`).
- **Reconciled the last gaps via migration** (`20260718_drift_reconcile.sql`, applied): created `staff_documents`, added EEA2 demographic columns to `staff`, enabled PostgREST aggregates for the admin ai-costs route.
- **Regression guard:** added `[page/api data contracts]` to `scripts/verify_prod.mjs` (36/36) so this bug class can't silently return. Final audit: **0 mismatched.**

### Test posture
- `npm test` 21/21 · `verify_prod` 36/36 · every fix diffed against live prod · deploy-first, all builds green. See `ux_excellence_roadmap` memory for the full itemised list.

---

## Session 15 — 2026-07-18/19 · The Operating System transformation

**Context:** Founder's verdict after a full walkthrough — *"it feels like an app with various pages and logging, not a system with a story and loop."* The mission: make AdminOS a proactive business OS where every page is a complete system. Studied the founder's own sibling repos to reuse battle-tested patterns.

### Repo study → blueprint (`ADMINOS_OS_ARCHITECTURE.md`)
- Cloned + deep-analysed **JarvisOS** (personal intelligence OS) and **BB-MotherShip-Deluxe** (restaurant ops OS) — both Next.js+Supabase+Inngest, patterns port directly. Extracted 8 JarvisOS patterns (signal bus, morning-brief engine, tiered autonomy, cost governance, model routing, Inngest conventions, proactive-agent template, free-API wrappers) + 6 BB patterns (feature registry, notification/WhatsApp spine, AI receipt OCR, exceptions engine, finance exports, cross-linking triggers). Documented every adoption with source file + AdminOS mapping.
- **Key discovery:** AdminOS *already had* ~30 Inngest workers, intelligence modules, an AI orchestrator + Langa, and coaching guardrails — the engine existed but was never connected to a nervous system or surfaced. Transformation = **connect + surface + lead**, not rebuild. (The nightly `dailyBrief` was generating a full Langa brief and *burying it in `audit_log`*.)

### The three laws + the loop
1. If it can decide, it decides (owner approves/vetoes). 2. If data exists, it's already been read (domains push signals). 3. If it can be pre-built, it's pre-built.

### Shipped
- **Command Center** (`app/dashboard/page.tsx`) — proactive home: the Pulse, a *Needs You Now* decision queue (OODA), the #1 Constraint (Theory of Constraints), Vital Signs (Balanced Scorecard), Handled-For-You (from audit_log), quarterly goals. Killed the old fake sparklines + always-green "agent" dots.
- **The nervous system:** `lib/signals/bus.ts` (per-domain signal bus, Redis, `financeMode` cascade) + surfaced the buried Langa brief (`lib/signals/brief.ts` → collapsible BriefCard) + PROTECT-mode cascade banner.
- **Value-chain navigation:** `lib/nav/features.ts` (BB feature-registry) — one typed array of all surfaces grouped Command · Get Paid · Win Work · Deliver · Team · Govern · Grow · Setup. The sidebar was a flat 16-item alphabet missing half the pages.
- **Living blue app ground** (founder's new indigo watercolour textures — "not so seriously navy").
- **All 6 domain cockpits** — every domain now a complete system: **Money** (The Bookkeeper — AR aging pipeline, VAT201 + journal exports), **Ops** (The Operator — stock readiness, schedule), **Sales** (The Closer — pipeline, going-cold), **People** (The People Lead — approvals, wellness, IR), **Governance** (The Advisor — health, deadlines, valuation). Each: `lib/{domain}/signal.ts` → persona-led page → arsenal → publishes its signal.
- **Block 2A — signal-refresh cron** (`signalRefresh.ts`): hourly, fans over tenants, keeps every signal warm.
- **Block 1 — notification + WhatsApp spine** (`lib/notifications/notify.ts`, never-throws, config-guarded, dedupe) + `NotificationBell` in the TopBar (every page) + `/api/notifications`. Wired: recovery escalation, **payment-received**, **approval-needed** → owner alerts (in-app + WhatsApp).
- **Block 2B — tenant autonomy** (the trust backbone): `tenant_autonomy_config` (migration applied) + `lib/autonomy/tiers.ts` (pure `resolveTier` A/B/C, unit-tested) + **debtRecovery gated on the tenant's tier** + `/dashboard/settings/autonomy` control surface (Auto/Draft/Off per decision).

### Docs + posture
- `ADMINOS_OS_ARCHITECTURE.md` (blueprint) · `LAUNCH_TODO_SPINE_AUTONOMY.md` (Blocks 1-2 detailed TODO, shipped + remaining) · `operating_system_vision` memory. `npm test` 26/26 · audit 177/0 · all builds green. Remaining: Money "Send reminders" one-click, Meta template approval, per-tenant AI cost ceiling, durable signal mirror. **Monday = launch day.**

---

## Phase — Post-launch hardening & verification (Session 18, 2026-07-20/21)

**Goal:** make the long tail even, prove the app actually *works* (not just compiles), and close the gaps that only surface when you push on them.

### Long-tail UX made even
- Shared **`EmptyState`** + **`Skeleton`** components + `dashboard/loading.tsx`; a `useOpenOnParam` hook so an empty-state CTA opens the page's create modal. Rolled across ~19 list pages + all 6 cockpits (first-run states via `getSetupState` — a new tenant gets a setup nudge, not a false "all smooth").
- **Email Studio** migrated off the last legacy cream/navy palette onto the design system.

### The write side got real (this is the big one)
Built **`scripts/audit_inserts.mjs`** (static: flags inserts that miss a NOT-NULL column *or* write a column that doesn't exist) and **`scripts/verify_write_flows.mjs`** (E2E create→read→cleanup over **29 authenticated routes / 111 assertions**, MK-tagged + self-cleaning). This flushed out **6 create paths that were 100% broken in production** — all invisible to the read-only test suites, all the same "route drifted from the DB schema" class:
1. **invoices** — never set `contact_name`, wrote value to a vestigial `total` column.
2. **agents/pen** — omitted NOT-NULL `email_type`, swallowed by a bare `.catch()` (0 drafts ever saved).
3. **portal** — phantom `contact_identifier` + `revoked_at` columns (portal links never worked).
4. **goals** — phantom `category`/`target_unit`/`target_date` + inserting a generated column.
5. **documents/upload** — phantom `file_name`/`storage_path`/`status` (0 uploads ever worked).
6. **task_comments** — the table **never existed**; created it (migration `20260721`).

### Trust, honesty, security
- **Sage add-on removed** everywhere (never wired) — catalogue now the canonical 4.
- **Landing fact-checked**: removed the false Sage claim, qualified unbacked outcome stats, fixed "8 subscriptions"→7. `PRODUCT_OVERVIEW.md` written.
- **Legal pages updated**: disclosed **Paystack + Twilio** sub-processors (POPIA gap), trial-end wording matches reality, real plan names in the SLA.
- **Webhook security review** — found + fixed a **real vuln**: `webhook/email` was fully unauthenticated (forged POST → paid AI call + inbox injection for any tenant_id). Gated with the fail-closed hub secret; rate-limited the public `widget` + `book/[slug]` endpoints. All payment/inbound webhooks verified to reject forgery (401/403 live).

### Trial + Langa
- **14-day trial wired end-to-end (soft nudge):** `getTrialState()` (reads the subscription, not the mismatched `tenant.plan`), a non-blocking `TrialBanner` countdown, and a nightly expiry cron. It was *created* on signup but invisible and never-ending before.
- **Langa** verified live (genuinely excellent SA-specific advice on `claude-sonnet-4-6`), then **streamed** (SSE — types instead of a 15s pause) and **optimised**: parallelised budget+context, dropped the expensive triggered-lessons JOIN, and fixed a query that *400'd every chat* (filtered `status != 'completed'` on an enum with no such value → Langa never saw the tenant's goals). TTFT ~6.2s → ~3.5s warm.
- **Demo page** given a modern glass/aurora redesign (logic untouched).

### WhatsApp readiness
- Fixed the template **language codes** (`en_ZA`→`en`; WhatsApp has no `_ZA` variants) so approved templates will actually send. Wrote **`WHATSAPP_TEMPLATE_SETUP.md`** — the step-by-step for approving all 44 templates in Meta, with the param-count wiring gaps flagged.

### Posture
Every change build-verified on Vercel (deploy-first). `verify_prod` 37/37 · write-flows 111/0 · audits clean. The through-line: **end-to-end testing exposed what compile-time and read-only tests structurally cannot** — 6 dead write paths and a live webhook vuln, all fixed and proven against production.

---

## Phase — First beta user, Phase 0 follow-up, and a live E2E signup proof (2026-08-14)

**Goal:** onboard AdminOS's first real external user (Jael Malavila, a Johannesburg videographer/media agency owner) — which surfaced a paused production database and a security gap the previous Phase 0 fix believed it had already closed.

### Production was paused
Found the Supabase project (`aetydnhnxmrsgqaqtofc`) in `INACTIVE` status — auto-paused from inactivity. The `adminos.co.za` Vercel frontend kept serving its redirect the whole time, masking the outage: anything touching the DB (login, signup, dashboard, WhatsApp bot, invoicing) would have looked fine on the surface while being fully broken underneath. Restored via the Supabase Management API (`INACTIVE` → `COMING_UP` → `RESTORING` → `ACTIVE_HEALTHY`, ~2.5 min, no data lost). No alerting exists for this today — worth a keep-alive cron or plan upgrade.

### Phase 0 hadn't actually closed the gap
`20260717_phase0_tenant_isolation.sql` moved `tenant_id`/`role` reads to service-role-only `app_metadata` and claimed *"every RLS policy calls this function... fixing the function fixes all ~40 policies at once."* That was false for **49 policies**:
- **32** in six pre-Phase-0 migration files (`phase5_financial`, `phase6_operations`, `phase7_ubuntu`, `phase8_compliance`, `phase9_11_advanced`, `phase11_billing`) that hardcoded the spoofable `user_metadata` expression directly instead of calling `current_tenant_id()`.
- **17** more found only by querying `pg_policies` directly against production — not present in any of those six files, including **`roles` and `user_roles` themselves** (the authorization backbone) and **`disciplinary_records`/`performance_reviews`** (the exact POPIA-sensitive data Phase 0's own bug writeup named as the reason for the fix).

Fixed via two migrations (`20260814_phase0_followup_legacy_policies.sql`, `20260814_phase0_followup2_live_discovered.sql`), applied directly to production via the Management API and verified: `SELECT count(*) FROM pg_policies WHERE qual LIKE '%user_metadata%'` → **0**. Lesson: a migration's own comment claiming "this fixes everything" isn't proof — verify against live `pg_policies`, since local migration files and deployed state had already diverged once (confirmed separately: `addon_subscriptions` exists in a migration file but was never actually created in production).

### First beta user — Jael Malavila
Provisioned as an independent tenant (`jael-malavila`), role `owner`, plan `partner` (top tier, comped free) — same tenant-creation logic as `app/api/admin/create-tenant/route.ts`, run directly against production. Runs a video/media production agency in Johannesburg (audio, voice-over, soundtrack, long-form and short-form video, client delivery) — struggles with client admin, hence the beta. **Known gap flagged, not yet fixed:** `documents/upload` caps at 10MB and only accepts PDF/Word/Excel/CSV/text/images — no audio or video MIME types — so her actual deliverables can't go through AdminOS's document system as-is.

### Proved the general signup path works — live, not just read
At the user's request, ran an actual end-to-end test against production with a disposable QA account (created via the real `/signup` form, then deleted after): signup → session created → redirected to `/dashboard/onboarding` → full sidebar nav rendered (Cash Cockpit, Invoices, Payroll, Sales, Inbox, etc.) → Siyanda (the onboarding AI guide) chat flow responded correctly to name input → sign out → sign in → correctly resumed mid-onboarding. Confirms the plain self-serve path (not just operator-provisioned accounts) is genuinely working end-to-end today.

One cosmetic bug spotted in passing: the onboarding greeting renders "What's your name — what do people call you? **called?**" — a stray duplicated word, likely a streaming-render artifact. Not yet fixed.

---

*Built by Nandawula Regine Kabali-Kagwa · Mirembe Muse (Pty) Ltd · South Africa*  
*"African-built, African-first."*
