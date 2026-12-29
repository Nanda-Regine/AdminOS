-- AdminOS plan ladder for 2027 (owner decision Dec 29 2026,
-- docs/audits/2026-12-29-PRICING-REVIEW.md). Data only, no schema change.
-- Apply AFTER reading who is on each plan and add-on today (see the review).
--
-- Plans: payroll, AI assistant and all four languages on every plan (enforced in
-- code, lib/billing/accessLogic). Staff caps 2 / 10 / 25 / 100. Client Portal
-- included from Grow. Ring stays a paid add-on (bundled on Partner). The AI
-- conversation numbers are no longer a plan limit (the daily AI budget is).
-- Partner is no longer self-serve (practice programme / white label on quote);
-- existing Partner tenants keep their plan.

UPDATE plan_catalogue SET max_staff = 2,   max_conversations_monthly = NULL, included_addons = '{}'::text[]                         WHERE slug = 'solo';
UPDATE plan_catalogue SET max_staff = 10,  max_conversations_monthly = NULL, included_addons = ARRAY['client_portal']               WHERE slug = 'grow';
UPDATE plan_catalogue SET max_staff = 25,  max_conversations_monthly = NULL, included_addons = ARRAY['client_portal']               WHERE slug = 'operate';
UPDATE plan_catalogue SET max_staff = 100, max_conversations_monthly = NULL, included_addons = ARRAY['client_portal']               WHERE slug = 'scale';
UPDATE plan_catalogue SET                  max_conversations_monthly = NULL, included_addons = ARRAY['client_portal','ring'], active = false WHERE slug = 'partner';

-- Off sale: Languages (free on every plan now) and Reach (sent over WhatsApp,
-- which AdminOS no longer has). Rows kept (never deleted) so history and any
-- paying subscriber still resolve; the billing page lists active rows only.
UPDATE addon_catalogue SET active = false WHERE slug IN ('languages', 'reach');

-- Check:
--   SELECT slug, price_monthly, max_staff, included_addons, active FROM plan_catalogue ORDER BY price_monthly;
--   SELECT slug, price_monthly, active FROM addon_catalogue ORDER BY price_monthly;
-- Then: anyone still PAYING for Languages or Reach (subscriptions.addon_languages /
-- addon_reach = true) should have that Paystack add-on cancelled and be told why.
