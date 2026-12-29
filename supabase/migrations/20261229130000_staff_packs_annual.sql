-- Extra-staff packs + yearly billing (Dec 29 2026). Apply WITH or BEFORE the code:
-- the nightly reconcile reads these columns.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS extra_staff_packs  INTEGER NOT NULL DEFAULT 0 CHECK (extra_staff_packs >= 0);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS billing_interval   TEXT    NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly','annual'));
-- The Paystack plan code they pay on now: tells the old monthly subscription (cancelled
-- after a switch to yearly) apart from the live one on the same plan.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS paystack_plan_code TEXT;

-- Yearly = 10 x monthly (2 months free), shown on the billing page.
UPDATE plan_catalogue SET price_annual = price_monthly * 10 WHERE slug IN ('solo','grow','operate','scale');

-- The 2026 seed's '+5 Staff Seats' row: price to R179, kept inactive (the billing page
-- shows staff packs in their own card, not the add-on grid).
UPDATE addon_catalogue SET price_monthly = 179, price_annual = NULL, active = false WHERE slug = 'extra_staff_5';
