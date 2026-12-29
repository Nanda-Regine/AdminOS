/**
 * Role matrix — the canonical answer to "which role may do what" in AdminOS.
 *
 * Three layers, in order:
 *
 *   ROLES        the six roles that exist. Nothing else is a role. (Routes that
 *                checked for 'hr_manager' or 'super_admin' were checking for
 *                roles no tenant can ever hold — super-admin is the `admins`
 *                table, see lib/auth/context.ts, not a tenant role.)
 *   PERMISSIONS  the capabilities stored on each tenant's `roles` row. Tenants
 *                may customise a role's permission list, so routes must check
 *                permissions, never role names.
 *   ACTIONS      what a route does, mapped to the one permission it needs —
 *                or 'member' when any role in the tenant may do it (own data:
 *                clock-in, own payslip, mark own notification read).
 *
 * A route declares an action (`withRoute({ action: 'payroll.distribute' })`)
 * and never names a role or permission itself. Changing who may distribute
 * payroll is then a one-line edit here, reviewed in one place.
 *
 * This file has no imports on purpose: tests load it directly under
 * `node --experimental-strip-types`, which cannot resolve the `@/` alias.
 */

export const ROLES = ['owner', 'admin', 'manager', 'staff', 'field_agent', 'client', 'accountant'] as const
export type RoleName = (typeof ROLES)[number]

export const ALL_PERMISSIONS = [
  'manage_staff',
  'view_financials',
  'approve_leave',
  'view_payroll',
  'manage_settings',
  'manage_billing',
  'view_analytics',
  'send_broadcasts',
  'manage_invoices',
  'manage_contacts',
  'manage_documents',
  'manage_inventory',
  'view_own_data_only',
  'view_communications',
  // Marker on the outside accountant's role: narrows what the money and payroll
  // permissions allow (see ACCOUNTANT_DENIED). Grants nothing by itself.
  'outside_accountant',
] as const
export type Permission = (typeof ALL_PERMISSIONS)[number]

/** Seeded onto each new tenant's `roles` rows (seedDefaultRoles). */
export const DEFAULT_ROLE_PERMISSIONS: Record<RoleName, Permission[]> = {
  owner: [
    'manage_staff', 'view_financials', 'approve_leave', 'view_payroll',
    'manage_settings', 'manage_billing', 'view_analytics', 'send_broadcasts',
    'manage_invoices', 'manage_contacts', 'manage_documents', 'manage_inventory',
    'view_communications',
  ],
  admin: [
    'manage_staff', 'view_financials', 'approve_leave', 'view_payroll',
    'manage_settings', 'view_analytics', 'send_broadcasts',
    'manage_invoices', 'manage_contacts', 'manage_documents', 'manage_inventory',
    'view_communications',
  ],
  manager: [
    'view_financials', 'approve_leave', 'view_analytics',
    'manage_invoices', 'manage_contacts', 'manage_documents', 'manage_inventory',
  ],
  staff: [
    'manage_contacts', 'manage_documents', 'view_own_data_only',
  ],
  field_agent: [
    'manage_contacts', 'view_own_data_only',
  ],
  client: [
    'view_own_data_only',
  ],
  // Dec 29 2026: the business's outside accountant or bookkeeper. Money,
  // payroll and reports; no settings, billing, staff records or customer chats.
  // Does not use a staff seat.
  accountant: [
    'view_financials', 'view_payroll', 'view_analytics', 'outside_accountant',
  ],
}

/** Roles an owner or admin can give someone from the Staff page (never owner or client). */
export const ASSIGNABLE_ROLES = ['staff', 'field_agent', 'manager', 'admin', 'accountant'] as const
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number]
/** Outside the payroll and the seat count. */
export const NON_SEAT_ROLES: readonly string[] = ['accountant']

/** Any role in the tenant. Use only for actions on the caller's own data. */
export const MEMBER = 'member' as const
export type Requirement = Permission | typeof MEMBER

/**
 * Every authorised action in the app. Grouped by the domain sweeps in
 * BUILD_JOURNEY_ADMINOS.md Session 16b Phase 2; each domain session confirms
 * and extends its block before migrating routes onto withRoute.
 */
export const ACTIONS = {
  // ── Observability ────────────────────────────────────────────────────────
  'push.web':             MEMBER,              // a user turning browser notifications on or off for themselves
  'observe.report':       MEMBER,              // a browser reporting its own crash or page view
  // ── Money ────────────────────────────────────────────────────────────────
  'invoices.read':        'manage_invoices',
  'invoices.write':       'manage_invoices',
  'money.read':           'view_financials',   // cashflow, valuation, money overview, reports
  'money.write':          'view_financials',   // quick sale, categorisation, profit-first
  'bank.read':            'view_financials',   // imported bank statements + reconciliation
  'bank.write':           'view_financials',   // import, categorise, confirm a match (marks the invoice paid)
  'expenses.submit':      MEMBER,              // anyone can submit a claim…
  'expenses.approve':     'view_financials',   // …only finance approves it
  'expenses.read_all':    'view_financials',   // everyone else sees only their own claims
  'payroll.read':         'view_payroll',
  'payroll.run':          'view_payroll',
  'payroll.distribute':   'view_payroll',
  'payslip.read_own':     MEMBER,
  'inventory.read':       'manage_inventory',
  'inventory.write':      'manage_inventory',
  // Procurement sits with stock: same permission the suppliers page checks.
  'suppliers.read':       'manage_inventory',
  'suppliers.write':      'manage_inventory',

  // ── People / HR ─────────────────────────────────────────────────────────
  'staff.read':           'manage_staff',      // staff rows carry salary + ID numbers
  'staff.write':          'manage_staff',
  'staff.directory':      MEMBER,              // names + job titles only — the colleague list in the staff app
  'leave.request':        MEMBER,
  'leave.approve':        'approve_leave',
  'clock.self':           MEMBER,              // own clock events; HR (staff.write) may act for anyone
  'hr.records':           'manage_staff',      // disciplinary, performance, EE, IR log, safety register
  'ir.own':               MEMBER,              // an employee reads and acknowledges their own IR records
  'safety.report':        MEMBER,            // OHSA: anyone can report an incident…
  'shifts.read':          MEMBER,              // the roster is the team's to see…
  'shifts.write':         'manage_staff',      // …HR builds it
  'announcements.read':   MEMBER,
  'announcements.write':  'send_broadcasts',
  'handbook.read':        MEMBER,
  'handbook.write':       'manage_staff',      // policies are HR documents
  'handbook.acknowledge': MEMBER,

  // ── Customers & comms ───────────────────────────────────────────────────
  'contacts.read':        'manage_contacts',
  'contacts.write':       'manage_contacts',
  // Bookings are customer appointments; the bookings page checks manage_contacts.
  'bookings.read':        'manage_contacts',
  'bookings.write':       'manage_contacts',
  'broadcasts.read':      'send_broadcasts',     // reach campaigns + sequences lists
  // Knowledge base articles answer customers on WhatsApp: everyone reads them,
  // the document keepers write them.
  'kb.read':              MEMBER,
  'kb.write':             'manage_documents',
  // POPIA erasure of a customer's conversation history (s24 correction/deletion).
  'privacy.erase':        'manage_settings',
  'communications.read':  'view_communications', // inbox, ring
  'communications.reply': 'view_communications',
  'broadcasts.send':      'send_broadcasts',     // reach campaigns, push to colleagues
  // Email Studio drafts with the Pen agent, an orchestrator persona that reads
  // business data — same requirement as the other orchestrator agents.
  'email.drafts':         'view_analytics',
  // Staff chat (the Hub). Any member may chat; which chats they can read is
  // decided by participation (lib/hub/rules.ts), never by permission.
  'hub.use':              MEMBER,
  'hub.broadcast':        'send_broadcasts',     // post in the announcements channel

  // ── Ops ─────────────────────────────────────────────────────────────────
  // Tasks have no dedicated permission yet (see memory
  // adminos-page-level-authorization-gap) — every member can work tasks.
  'tasks.read':           MEMBER,
  'tasks.write':          MEMBER,
  'documents.read':       'manage_documents',
  'documents.write':      'manage_documents',
  // ── Govern ──────────────────────────────────────────────────────────────
  // Contracts and the compliance calendar sit with finance: both pages check
  // view_financials. Licences/permits sit with HR (the licences page checks
  // manage_staff).
  'contracts.read':       'view_financials',
  'contracts.write':      'view_financials',
  'compliance.read':      'view_financials',
  'compliance.write':     'view_financials',
  'licences.read':        'manage_staff',
  'licences.write':       'manage_staff',

  // ── Insight / settings ──────────────────────────────────────────────────
  'analytics.read':       'view_analytics',
  // Goals, NPS, loyalty, benchmarks, coaching, mentorship and projects are
  // owner/manager insight surfaces (no staff-facing page).
  'insight.write':        'view_analytics',
  'settings.read':        'manage_settings',
  'settings.write':       'manage_settings',
  'billing.manage':       'manage_billing',

  // ── Self-service ────────────────────────────────────────────────────────
  'notifications.own':    MEMBER,
  // Tenant-level alerts (notifications with no user_id): overdue debts, bank
  // detail changes, payroll, approvals. Management-only — they used to show in
  // every login's bell, staff app included.
  'alerts.read':          'view_analytics',
  'academy.learn':        MEMBER,
  'profile.own':          MEMBER,
} as const satisfies Record<string, Requirement>

export type Action = keyof typeof ACTIONS

export function requirementFor(action: Action): Requirement {
  return ACTIONS[action]
}

/**
 * The single authorisation predicate. `permissions` are the caller's
 * permissions in *this* tenant (from their `roles` row, already resolved by
 * getContext). Super-admins pass everything.
 */
export function can(
  caller: { permissions: readonly string[]; isSuperAdmin?: boolean },
  action: Action,
): boolean {
  if (caller.isSuperAdmin) return true
  if (caller.permissions.includes('outside_accountant') && ACCOUNTANT_DENIED.has(action)) return false
  const need = ACTIONS[action]
  if (need === MEMBER) return true
  return caller.permissions.includes(need)
}

/**
 * True for roles scoped to their own records (staff, field_agent, client by
 * default). MEMBER actions such as tasks.read let these roles in, but list
 * reads must then narrow to the caller's own rows. Super-admins are unscoped.
 */
export function seesOnlyOwnData(caller: { permissions: readonly string[]; isSuperAdmin?: boolean }): boolean {
  return !caller.isSuperAdmin && caller.permissions.includes('view_own_data_only')
}

/** Which default roles may perform an action — for docs, tests and UI hints. */
/** The business's own decisions: an outside accountant prepares, the business decides and sends. */
const ACCOUNTANT_DENIED: ReadonlySet<string> = new Set(['payroll.distribute', 'contracts.write', 'expenses.approve'])

export function defaultRolesFor(action: Action): RoleName[] {
  return ROLES.filter((role) => can({ permissions: DEFAULT_ROLE_PERMISSIONS[role] }, action))
}

export function isRoleName(value: unknown): value is RoleName {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
