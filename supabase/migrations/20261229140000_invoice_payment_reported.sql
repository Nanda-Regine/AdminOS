-- Client portal "I've paid" (Dec 29 2026). The customer's report pauses automatic
-- reminders for 5 days (lib/invoices/paymentReport); only a bank-statement match
-- marks the invoice paid.
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_reported_at   TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_reported_note TEXT;
