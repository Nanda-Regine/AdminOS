# AdminOS plans, pricing and features: do they make sense? (Dec 29 2026)

Inputs: the code on `origin/main` (landing `app/page.tsx`, `plan_catalogue` seed, gates, chat, portal), the owner's direction (no WhatsApp; trial can be a higher plan; isiXhosa free; Solo = owner + 2 staff), and current South African prices (sources at the end). Market prices are vendor pages and 2026 comparison sites, which disagree in places; ranges are given.

## 1. What AdminOS really sells today (code truth)

| Claim on site or in the catalogue | Reality in code | Verdict |
|---|---|---|
| "100 / 500 / 2,000 / unlimited AI conversations" on every plan card | Counted only in the old WhatsApp path (and workflow triggers). The website chat widget stores visitor messages for a human to answer; it does not reply with AI. AI use is really limited by daily AI budgets per plan (`lib/ai/costControls.ts`). | The headline number on every card meters something customers barely use. **Replace it.** |
| Client Portal R299: "clients view invoices, **pay online**" | No payment rail on invoices or in the portal (no PayFast, Paystack, Yoco or Ozow link). | **Claim not backed.** Either build pay-by-link or change the copy now. |
| Reach R199: broadcasts to contacts | Sends over WhatsApp (`phone_number_id`), which AdminOS no longer has. Removed from the landing page, still in `addon_catalogue` and on the billing page. | **Sells a feature that cannot work.** Pull from sale. |
| Languages R99: "all 11 SA languages" (upgrade overlay) | Detection knows English, Afrikaans, isiZulu, isiXhosa. The landing says 4. | Overlay copy overclaims. And if isiXhosa is free, the add-on is isiZulu only. |
| Payroll + PAYE/UIF/SDL from Operate (R1,999) | Built (run, EMP201, payslips, distribute). | Real, but priced too high (see section 3). |
| Ring R349 (AI voice via Twilio) | Built and gated. | Real and distinctive. Keep. |
| Board pack, valuation, exit score (Scale) | Built. | Real. Right buyer at Scale. |

## 2. What the market pays (South Africa, 2026)

| Need | Typical tool | Price |
|---|---|---|
| Accounting + invoicing (1 user) | Sage Accounting Start | R240 to R270/mo |
| Accounting (2 to 5 users) | Sage Standard / Xero Standard | R435 to R490 / R857 per month |
| Payroll | SimplePay | About R95 (1 employee), R249 (10), R429 (25), before VAT |
| Clock-in + leave | ClockSmart / HR Hero / SmartHR | R29 to R50 per employee; SmartHR R170 + R10/employee |
| HR suite | FlexHR / market range | R65 per employee; R50 to R150 per employee typical |
| All-in-one suite | Zoho One | R518 to R630 per employee per month |

What SMMEs say: recurring subscription fees are the top cost barrier (48% of 1,400 SMMEs; set-up costs only 14%), and 28% still run without financial tools (Shoprite / World Wide Worx 2026). So low entry, annual discounts and an obvious payback beat feature lists.

**A typical 6-staff business (salon, plumber, clinic)** buys today: payroll about R150 to R200, clock-in and leave about R175 to R300, and often a ChatGPT-style subscription about R370. That's **about R700 to R900 a month in point tools, before accounting** (AdminOS does not replace Sage or Xero; see section 5).

## 3. Does the ladder make sense?

**Price points: yes.** R349 / R899 / R1,999 / R3,999 sit sensibly against the market. Grow at R899 is right at the price of the point-tool stack it replaces, so it wins on one login, SA compliance and the AI.

**Where it breaks:**
1. **The payroll cliff.** Payroll is the one thing every business with staff must do monthly (BCEA payslips, PAYE, UIF, SDL). Today it starts at Operate (R1,999). A 3 to 10 staff business can get payroll and clock-in elsewhere for R300 to R500, so it would pay R1,999 for AdminOS or leave. **Move payroll down to every plan, sized by the staff cap.**
2. **The staff cliffs.** Caps of 5, 20 and 100 mean the 6th employee costs R1,100 a month more. The market prices staff per head (R29 to R50). **Add extra seats** instead of forcing a jump.
3. **The meter is wrong.** "AI conversations" no longer describes the product (section 1). The value is Langa (the advisor), the drafts, the brief and the reminders. Use fair-use AI on every plan with the daily budgets as the guard, and stop printing numbers that mean nothing.
4. **Partner R9,999 has no clear buyer.** In South Africa, small business software spreads through accountants and bookkeepers (that's how Sage and Xero grow). A practice programme sells more than a R9,999 tier.
5. **No annual option at checkout**, though `plan_catalogue` already holds annual prices (10× monthly). Annual billing answers the "recurring fee" barrier and improves her cash flow.

## 4. Recommended ladder

| | **Solo** R349 | **Grow** R899 | **Operate** R1,999 | **Scale** R3,999 |
|---|---|---|---|---|
| Who | Owner + up to 2 staff | Up to 10 staff | Up to 25 staff | Up to 100 staff, branches |
| Extra staff | R39 per employee per month | R39 | R39 | R29 |
| Getting paid | Invoices, quotes, reminders, debt recovery, **pay-by-link** (once built) | + Client Portal included | same | same |
| People | Payroll + payslips (PAYE/UIF/SDL), clock-in, leave | + shifts, staff chat, Employee OS | + SOPs, tasks, inventory | + multi-branch |
| Compliance | POPIA centre | + documents intelligence | + compliance calendar | + board pack |
| Insight | Daily brief, Langa (fair use) | + Academy | + health score | + valuation, exit readiness, SLA |
| Languages | English, Afrikaans, isiXhosa, isiZulu on every plan | same | same | same |
| Add-ons | Ring R349 | Ring | Ring | Ring included? (her call) |

- **Annual:** pay 10 months, get 12 (the catalogue already holds these prices).
- **Trial:** 14 days on **Operate** (everything except the Scale growth suite), then choose a plan. After that, read-only until they choose (already built).
- **Practice programme (replaces Partner as a tier):** free practice login to manage client businesses, 20% off client subscriptions or a 20% revenue share, a listing as an AdminOS partner. White label stays "on quote".
- **Languages add-on: retire it.** With English, Afrikaans and isiXhosa free, the add-on would be isiZulu alone for R99. That's a poor offer and a worse look in a country of 11 official languages. Make all supported languages free and sell it as a reason to choose AdminOS. Fix the "all 11 languages" copy to what is detected.
- **Reach: pull from sale** until it runs on email, SMS or app push.
- **Client Portal at R299:** keep it included from Grow; don't sell it standalone until pay-by-link exists.

### On her three calls
- **Solo = owner + 2 staff: agree.** It fits the SA micro business (a salon owner with two stylists, a plumber with two assistants). It only works if Solo includes payroll for those two; otherwise they still need SimplePay.
- **Trial on a higher plan: agree,** on Operate. People buy what they have used; a Solo trial hides the best of the product.
- **isiXhosa free: agree, and go further:** all four detected languages free.

## 5. What's missing (ranked by what the market pays for)

1. **Pay-by-link on invoices and in the portal** (Paystack or PayFast for the business's own account, plus Yoco or Ozow later), auto-marking invoices paid. AdminOS's headline is getting paid; without this, debt recovery stops at a reminder. Also fixes the "pay online" claim.
2. **Accountant handoff.** Most SME accountants run Sage or Xero, so they will ask for the books there. Minimum: a monthly accountant pack (sales, expenses, payroll journals as CSV). Better: Xero or Sage sync. Without it AdminOS is a second system next to the books, which is the hardest sell.
3. **Payroll year-end:** EMP501 reconciliation, IRP5/IT3(a) and UIF uFiling exports (check what exists beyond EMP201). Payroll buyers churn at reconciliation time if this is manual.
4. **Annual billing and extra seats at checkout** (two Paystack plans per tier, plus a per-seat add-on).
5. **An AI first reply on the website chat** (in the visitor's language), with handover to a person. That makes "AI that answers your customers" real again without WhatsApp, and gives the Ring add-on a written twin.
6. **Practice programme** (section 4).
7. **Reach rebuilt** on email, SMS or push, if broadcast still matters.

## 6. Order of work (proposal)

1. Copy fixes now (claim integrity): drop the conversation numbers, "pay online", "11 languages"; pull Reach.
2. Ladder changes in `plan_catalogue` + gates: payroll on every plan, caps 2/10/25/100, Operate trial, free languages (code is ready on `fix/billing-gates` for all but the catalogue rows).
3. Pay-by-link (the biggest revenue unlock for her customers, and so for her).
4. Annual billing + extra seats at checkout.
5. Accountant pack, then payroll year-end, then AI first reply on web chat.

## Sources
- [Sage Accounting South Africa](https://www.sage.com/en-za/sage-business-cloud/accounting/); [Sage Accounting price in rand (Software Register)](https://softwareregister.co.za/register/sage-accounting); [Accounting software in SA 2026, prices in rand](https://aiguide.co.za/guides/accounting-software-south-africa)
- [Xero South Africa pricing](https://www.xero.com/za/pricing-plans/); [Xero pricing SA 2026 (SmallBizSense)](https://smallbizsense.co.za/blog/xero-pricing-south-africa/)
- [Payroll services SA 2027, 20 providers ranked (Employsome)](https://employsome.com/payroll/payroll-services-south-africa/); [SimplePay vs Sage vs Stip 2026](https://stip.co.za/blog/simplepay-vs-sage-vs-stip); [SimplePay via SMTax](https://www.smtax.co.za/payroll/simplepay-payroll-software)
- [ClockSmart](https://www.clocksmart.co.za/); [HR Hero](https://hrhero.co.za/); [SmartHR SA pricing](https://africa.smarthr.co.ke/pricing/south-africa); [FlexHR pricing](https://flexhr.co.za/Home/Pricing); [EasyEmployHR](https://easyemployhr.co.za/)
- [Zoho One pricing in SA (Moxie)](https://moxietech.co.za/pricing/zoho-one); [NewLeaf People pricing](https://newleafpeople.com/pricing)
- [Shoprite State of the SMME 2026](https://www.shopriteholdings.co.za/newsroom/2026/smme-report-2026.html); [Amazon Small Business Digital Adoption Report 2026 (World Wide Worx)](https://www.worldwideworx.com/amazon-digital-adoption-report-2026/); [Visa: gap in digital tools used by SA SMEs](https://www.bizcommunity.com/article/visa-identifies-gap-in-digital-tools-used-by-sa-smes-295847a)

## 7. Staff chat: how it works today and how it scales (Dec 29 2026)

**Who you can chat with.** Only people who have an AdminOS login at the same business: owner, admins and staff (client logins are excluded; client chat is separate). A staff member gets a login when the owner adds them in Staff and taps Invite: AdminOS makes a one-time code (valid 7 days) and a ready-made message the owner sends by SMS or copies into any app. The staff member installs the app, taps "I have an invite code", enters it and sets a password. From then on they show up in Chat → People.

**How a message reaches the other person.**
1. The message is saved in the AdminOS database (Supabase).
2. A phone notification goes to the recipients (Expo push to the app, web push to browsers), showing the sender and a preview.
3. The screen picks up new messages by checking every 3 seconds in an open chat, every 15 seconds on the chat list, and every 30 seconds for chat details.

**What holds at scale and what doesn't.**
| Part | Today | Limit | Plan (in-house, no new third party) |
|---|---|---|---|
| Delivery to an open screen | Polling every 3s | Each open chat costs about 20 requests a minute. 1,000 people with chat open is about 20,000 requests a minute to the Worker and the database, mostly returning nothing. | One Cloudflare Durable Object per business, holding WebSockets: the server pushes each message once to everyone online; polling stays only as the offline fallback (every 30 to 60s). Same Cloudflare account, no new vendor. |
| Phone notifications | Expo push + web push | Fine to thousands; Expo is the one outside service. | Keep. Huawei phones without Google services get no push: the app then relies on polling (needs a note in the AppGallery listing). |
| Attachments | Supabase Storage bucket `hub-attachments` | Breaks the house rule (files go to Cloudflare R2, images to Cloudinary) and costs money on the Supabase free tier. | Move to R2 with signed URLs. |
| Team size | 100 people per team chat | Matches Scale (100 staff). | Fine; announcements reach the whole business. |
| Search | Database search | Fine at SME size. | Add an index on message text when a business passes about 100k messages. |
| Inviting staff | Code by SMS or copy-paste | Owner has to send each code. | Add email invites (sent by AdminOS) and a printable QR sheet for staff without email. |

**Recommendation:** WebSocket delivery on Durable Objects and attachments on R2 are the two to build before AdminOS sells to businesses with 50 or more staff; the rest can wait.
