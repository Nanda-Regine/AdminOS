import { inngest } from '@/inngest/client'
import { supabaseAdmin } from '@/lib/supabase/admin'
import { sendEmail } from '@/lib/email/send'
import { renderEmail } from '@/lib/email/layout'
import { notifyTenant } from '@/lib/notifications/notify'
import { getTenantAutonomy } from '@/lib/autonomy/config'
import { resolveTier } from '@/lib/autonomy/tiers'

// Listens for booking confirmations and emails the customer a reminder 24h before start
export const bookingReminderFunction = inngest.createFunction(
  { id: 'booking-reminder-24h', retries: 2, triggers: [{ event: 'adminos/booking.confirmed' }] },
  async ({ event, step }: any) => {
    const { tenant_id, booking_id } = event.data as {
      tenant_id: string
      booking_id: string
    }

    // Step 1: Fetch booking details to determine when to wake up
    const booking = await step.run('fetch-booking', async () => {
      const { data, error } = await supabaseAdmin
        .from('bookings')
        .select('id, tenant_id, contact_id, service_id, start_at, status, notes').is('deleted_at', null)
        .eq('id', booking_id)
        .eq('tenant_id', tenant_id)
        .maybeSingle()

      if (error) throw new Error(`Booking fetch failed: ${error.message}`)
      if (!data) throw new Error(`Booking ${booking_id} not found`)
      return data
    })

    // Only live, future bookings get a reminder (a back-dated entry made for
    // the record must not text the customer about a visit that's over).
    if (booking.status !== 'confirmed' && booking.status !== 'pending') {
      return { booking_id, skipped: true, reason: booking.status }
    }
    if (new Date(booking.start_at).getTime() <= Date.now()) {
      return { booking_id, skipped: true, reason: 'in_the_past' }
    }

    // Calculate sleep duration: wake up 24h before start_at
    const startAt = new Date(booking.start_at).getTime()
    const reminderAt = startAt - 24 * 60 * 60 * 1000
    const now = Date.now()
    const sleepMs = reminderAt - now

    if (sleepMs > 0) {
      await step.sleep('wait-until-reminder-time', sleepMs)
    }

    // Step 2: Re-fetch booking to confirm it's still active (not cancelled while sleeping)
    const freshBooking = await step.run('re-fetch-booking', async () => {
      const { data } = await supabaseAdmin
        .from('bookings')
        .select('id, contact_id, service_id, start_at, status').is('deleted_at', null)
        .eq('id', booking_id)
        .maybeSingle()
      return data
    })

    if (!freshBooking || !['confirmed', 'pending'].includes(freshBooking.status as string)) {
      return { booking_id, skipped: true, reason: 'cancelled_before_reminder' }
    }

    // Step 3: Fetch contact and service details
    const [contact, service] = await step.run('fetch-contact-and-service', async () => {
      const [contactResult, serviceResult] = await Promise.all([
        supabaseAdmin
          .from('contacts')
          .select('id, full_name, email').is('deleted_at', null)
          .eq('id', freshBooking.contact_id)
          .maybeSingle(),
        supabaseAdmin
          // Table is booking_services, not services — this lookup always
          // errored (relation does not exist), so `service` was always
          // undefined below.
          .from('booking_services')
          .select('id, name, duration_minutes, price').is('deleted_at', null)
          .eq('id', freshBooking.service_id)
          .maybeSingle(),
      ])
      return [contactResult.data, serviceResult.data] as const
    })

    if (!contact?.email) {
      return { booking_id, skipped: true, reason: 'no_email' }
    }

    const to = contact.email as string
    const startDate = new Date(freshBooking.start_at)
    const dateStr = startDate.toLocaleDateString('en-ZA', {
      timeZone: 'Africa/Johannesburg',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
    const timeStr = startDate.toLocaleTimeString('en-ZA', {
      timeZone: 'Africa/Johannesburg',
      hour: '2-digit',
      minute: '2-digit',
    })

    const serviceName = service?.name ?? 'your appointment'
    const tenantRow = await step.run('fetch-business', async () => {
      const { data } = await supabaseAdmin.from('tenants').select('name, settings').eq('id', tenant_id).maybeSingle()
      const st = (data?.settings ?? {}) as Record<string, string | undefined>
      return { name: st.trading_name || data?.name || 'Your service provider', contactEmail: st.contact_email || st.owner_email, address: st.address }
    })

    // Autonomy gate: sending a reminder to the CUSTOMER is a proactive action, so
    // it honours the tenant's ops/booking_reminder tier. Default is 'A' — sends
    // automatically, preserving today's behaviour. 'B' drafts it for the owner;
    // 'C' just surfaces that the booking is coming up. Owner-facing notifications
    // are always allowed.
    const tier = await step.run('resolve-autonomy', async () => {
      const rows = await getTenantAutonomy(tenant_id)
      return resolveTier(rows, 'ops', 'booking_reminder')
    })

    if (tier !== 'A') {
      await step.run('surface-to-owner', async () => {
        const who = contact.full_name ?? 'A customer'
        await notifyTenant(tenant_id, {
          type: 'booking.reminder',
          title: tier === 'B' ? 'Booking reminder ready to send' : 'Booking coming up',
          body: tier === 'B'
            ? `Reminder drafted for ${who}'s ${serviceName} tomorrow (${dateStr} ${timeStr}). Auto-send is off — send it when you're ready.`
            : `${who} has ${serviceName} tomorrow (${dateStr} ${timeStr}).`,
          actionUrl: '/dashboard/bookings',
          dedupeKey: `booking-reminder-${booking_id}`,
          dedupeHours: 26,
        })
      })
      return { booking_id, sent: false, held_by_autonomy: tier, to, booking_start: freshBooking.start_at }
    }

    // Step 4: Email the reminder to the customer (tier A)
    await step.run('send-email-reminder', async () => {
      const mail = renderEmail({
        preheader: `${serviceName} tomorrow at ${timeStr}`,
        heading: 'Appointment reminder',
        paragraphs: [`Hi ${contact.full_name ?? 'there'}, just a reminder that you have ${serviceName} tomorrow.`, `${dateStr} at ${timeStr}`],
        note: tenantRow.contactEmail ? `To change or cancel, reply to this email or write to ${tenantRow.contactEmail}.` : 'To change or cancel, please contact the business directly.',
        business: { name: tenantRow.name, contactEmail: tenantRow.contactEmail, address: tenantRow.address },
      })
      await sendEmail({ to, subject: `Reminder: ${serviceName} tomorrow at ${timeStr}`, ...mail, fromName: tenantRow.name, replyTo: tenantRow.contactEmail })
    })

    return {
      booking_id,
      sent: true,
      to,
      booking_start: freshBooking.start_at,
    }
  }
)
