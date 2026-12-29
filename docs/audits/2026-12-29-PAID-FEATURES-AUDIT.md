# AdminOS paid features audit (Dec 29 2026)

Read from the code on branch `legal-a11y-dec27` (same billing code as origin/main 74a0e7d). I could not read the live database: `ADMINOS_SUPABASE_ACCESS_TOKEN` is in neither JarvisOS `.env.local` nor `adminos-git/.env.local`. So the prices below come from the migrations. The live rows may differ if they were edited in /operator/billing.

## What is on sale

| Plan | R/mo | Advertised (landing `app/page.tsx`) | Bundled add-ons |
|---|---|---|---|
| Solo | 349 | 1 person, 100 AI conversations, Inbox + Debt Recovery agents | none |
| Grow | 899 | 5 staff, 500 conversations, all 6 agents, Employee OS, Academy | Languages |
| Operate | 1,999 | 20 staff, 2,000 conversations, payroll, 2 WhatsApp numbers | Languages, Reach |
| Scale | 3,999 | 100 staff, unlimited conversations, valuation, exit score, branches, board pack, 3 numbers | + Client Portal |
| Partner | 9,999 | unlimited | + Ring |

Add-ons: Ring R349, Reach R199, Languages R99, Client Portal R299.

**Does the ladder make sense?** Yes as a price ladder: the steps are sensible for SA SMEs and bundling add-ons into higher plans is a good upgrade pull. What doesn't work is that most of what separates the plans is never checked by the code.

## What actually works

- **Checkout:** plans and add-ons go to the Mirembe Paystack hub → `/api/paystack/webhook` (protected by a hub secret). On `charge.success` it switches the plan or add-on on. It is `manage_billing` only.
- **Add-ons have one entitlement rule** (`lib/billing/addonLogic.ts`): paid and not expired, OR bundled by the plan. Ring, Reach and Client Portal (generation only) check it.
- **The free-upgrade hole is closed:** `/api/billing/plan` only flips the plan on a downgrade.
- **Conversation limits** are enforced per plan (Redis monthly counter + engine holding reply + owner notice).
- **Board pack** is gated to Scale.
- **Trial state** shows correctly on the billing page.

## What does not work (ranked by money at risk)

1. **A lapsed trial loses nothing.** The nightly cron sets `subscriptions.status='past_due'`, but nothing reads that status to restrict access: only the banner. Every trial is free forever.
2. **A cancelled or unpaid plan keeps its tier forever.** `subscription.disable` sets `status='cancelled'`, but `tenants.plan` stays `scale`, and every gate reads `tenants.plan`. Renewals write `current_period_end`, but nothing reads it.
3. **A downgrade does not stop the Paystack subscription.** `/api/billing/plan` lowers `tenants.plan` but doesn't cancel the higher Paystack plan. She keeps charging the higher amount, and the next renewal `charge.success` (tier `adminos_scale`) quietly upgrades them back. That is a chargeback and CPA complaint risk.
4. **Languages (R99) is sold but given to everyone.** The reply engine detects and answers in all languages for every tenant. Nothing checks the add-on (only `/api/tenant/me` reports it).
5. **Plan features are not gated.** Payroll (Operate), branches, valuation/exit score, benchmarks, health score (Scale) and Academy (Grow) have no plan check: 0 of 13 routes. A Solo tenant gets almost the whole product for R349. Only Board pack, conversations and the add-ons differ.
6. **Staff seats (1/5/20/100) are not enforced.** `max_staff` is only displayed; invites never check it.
7. **WhatsApp number counts (1/1/2/3) are not enforced** (no code). The "6 AI agents vs 2" split on Solo isn't enforced either.
8. **Add-on renewals depend on every `charge.success` reaching the webhook.** Expiry is set to +1 month on each charge. If one event is missed, the add-on turns off even though she was paid. The webhook always returns 200 (even on a DB error), so the hub never retries. Plans have the same problem in reverse (point 2).
9. **The Client Portal gate covers generation only.** Portal links generated before a lapse keep working (to be checked when fixing).
10. **Clean-up:** the PayFast fallback and `PLAN_AMOUNTS` in checkout duplicate the DB prices (dead code, but a landmine). The landing page hardcodes prices that must match `plan_catalogue` by hand.

## Store apps

The AdminOS Android app has **no upgrade or price screen**: billing lives on the web. That matches the B2B pattern (as with True Access) and needs no Play Billing, provided the app never links to checkout. Keep it that way; note it in the Play listing answers.

## Proposed fixes (on her approval)

- **F1, one access rule:** `effectivePlan(tenant)` = `tenants.plan` if the subscription is active (with a grace period) or still trialing; otherwise read-only on `solo` (data kept, never deleted). All gates use it. Fixes 1 and 2.
- **F2, downgrade = cancel the old Paystack subscription through the hub, then start the lower one.** Fixes 3.
- **F3, Languages gate** in the engine: no add-on → reply in English and Afrikaans only (or the tenant's chosen language). She decides which languages are free.
- **F4, plan gates** on payroll / branches / valuation / benchmarks / health score / academy, matching the landing page, with the existing `BillingGateOverlay` upsell in the UI. Then seat limits on invite and WhatsApp number limits on connect.
- **F5, webhook returns 500 on a DB error** so the hub retries; plus a nightly reconcile against Paystack subscriptions.
- **F6:** remove the dead PayFast path; the landing page reads prices from `plan_catalogue`.
- **Before any of this:** read the live `tenants` / `subscriptions` rows (needs the token) to see who is paying today and who would lose access, so no paying customer is cut off by mistake.
