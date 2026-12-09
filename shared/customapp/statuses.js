// CUSTOM APP → events: the closed sets of states an event, a guest, a seat and a table can be in.
// Shared by the server (the engine and its invariants) and the browser (labels). Every set is
// frozen: adding a value is a design change, and test/customapp-invariants.test.js fails until the
// new value is classified (a seat status that nothing counts would let a table be overbooked).

// A seat claim lives on the guest (guest.seat). There is no third status: a released seat is
// seat = null plus a history entry, and there are no holds that expire (spec s.10, invariant I9).
export const SEAT_STATUSES = Object.freeze(['reserved', 'confirmed']);
export const SEAT_LABELS = Object.freeze({ reserved: 'Reserved', confirmed: 'Seated' });

export const EVENT_STATUSES = Object.freeze(['draft', 'live', 'closed', 'archived']);
export const ARRIVAL = Object.freeze(['expected', 'checked_in', 'cancelled']);
export const ARRIVAL_VIA = Object.freeze(['desk', 'qr', 'reconcile']);
export const APPROVAL = Object.freeze(['none', 'pending', 'approved', 'rejected']);
export const GUEST_CLASSES = Object.freeze(['preferred', 'regular', 'employee', 'unlisted']);
export const TABLE_CLASSES = Object.freeze(['preferred', 'regular', 'employee', 'mixed']);
export const CLASS_LABELS = Object.freeze({ preferred: 'Preferred', regular: 'Regular', employee: 'Employee', unlisted: 'Unlisted', mixed: 'Mixed' });
export const SEAT_NUMBERS = Object.freeze(['all', 'preferred', 'none']);
export const STAGE_SIDES = Object.freeze(['left', 'right', 'top', 'bottom']);

// The runtime switches (design O3): changed by the event's Super Administrator, with no deploy.
export const FLAGS = Object.freeze(['registrationOpen', 'emailPaused', 'readOnly', 'pollMs', 'guestCheckIn']);
export const FLAG_LABELS = Object.freeze({
  registrationOpen: 'Self check-in open',
  emailPaused: 'Email paused',
  readOnly: 'Read only',
  pollMs: 'Refresh interval (ms)',
  guestCheckIn: 'Guest check-in',
});
// How guests check themselves in on the guest page (0.76, the guestCheckIn switch):
//   mobile  their surname and the last 4 digits of their mobile (or their full email): the default,
//           for every event made before 0.76 too (no value means mobile)
//   name    their first and last name only, as on the uploaded guest list: a name on the list checks
//           that guest in; a name that is not on the list, or that two guests share, gets a code for
//           the desk (since 0.83.1: before, from 0.76, a name not on the list added a new guest,
//           selfRegister). The stored value stays 'name'.
//   pick    (0.84) pick your name from the list, on a phone that scanned the reception QR only (the
//           event's presence key is required: the switch cannot be set to it without one). The guest
//           chooses "SURNAME, First name" from a drop-down of every guest on the list not yet
//           checked in (0.84.2; the type-ahead before), and confirms; or taps "I'm a walk-in" and types
//           their surname, first name and company: they are added, checked in at once and wait for a
//           table (selfRegister, source 'guest-page'). Either way every event staff member is told.
export const GUEST_CHECKIN = Object.freeze(['mobile', 'name', 'pick']);
export const GUEST_CHECKIN_LABELS = Object.freeze({ mobile: 'Surname and mobile digits', name: 'First and last name (guest list)', pick: 'Pick your name from the list (venue QR only)' });
export const guestCheckInOf = (flags) => (flags?.guestCheckIn === 'name' || flags?.guestCheckIn === 'pick' ? flags.guestCheckIn : 'mobile');
// Where a guest record came from, when not the imported list: 'guest-page' is a guest who added
// themselves on the guest page ("Added at the door"): in name mode from 0.76 to 0.83.0, and as a
// walk-in in pick mode since 0.84 (approval.via 'pick', with their company). Their approval is
// automatic, by this system actor (approval.by), recorded as { state: 'approved', auto: true }.
export const SOURCE_LABELS = Object.freeze({ 'guest-page': 'Added at the door' });
export const GUEST_PAGE_ACTOR = 'system:guest-page';
export const POLL_MS = Object.freeze({ min: 1000, max: 30000, staff: 2000 });
// How often each screen asks for changes (design A9), from the one pollMs switch (the staff
// interval): staff boards at pollMs (2 s), a guest page waiting for a table at twice that (4 s), a
// seated guest's page at five times (10 s). Raising the switch to 4000 gives staff 4 s and waiting
// guests 8 s on their next reply, with no deploy. Each reply adds up to 10% jitter, so a ballroom of
// phones does not ask in step.
export const POLL_FACTOR = Object.freeze({ staff: 1, pending: 2, seated: 5 });
export const POLL_JITTER = 0.1;
export function pollFor(flags, kind = 'staff', rand = Math.random) {
  const base = Math.min(POLL_MS.max * POLL_FACTOR.seated, Math.max(POLL_MS.min, Number(flags?.pollMs) || POLL_MS.staff) * (POLL_FACTOR[kind] || 1));
  return Math.round(base * (1 + POLL_JITTER * rand()));
}
// The flags on a guest record for the Super Administrator to look at.
export const GUEST_FLAGS = Object.freeze({
  reverified_other_device: 'Verified again from another device', referred_group: 'Sent to the Super Administrator to seat with their group',
  // Invitations (0.74): a guest who said No but holds a reservation that only a person releases.
  rsvp_no_with_seat: 'Said No to the invitation but holds a reserved seat (release it if right)',
});

// Invitations and replies (0.74). A guest's invitation (guest.invite) and their answer (guest.rsvp)
// are kept apart from their arrival, seat and seat email.
//   invite.state  none (never sent) | queued | sent | failed | revoked (the link no longer works)
//   rsvp          '' (no reply) | 'yes' | 'no'; an imported value ("Confirmed", "Maybe") is kept as
//                 it came and counts as no reply until the guest answers on their link
// The RSVP status staff see is one of RSVP_STATUSES, derived (counts.js rsvpStatusOf).
export const INVITE_STATES = Object.freeze(['none', 'queued', 'sent', 'failed', 'revoked']);
export const RSVP_ANSWERS = Object.freeze(['yes', 'no']);
export const RSVP_STATUSES = Object.freeze(['not_invited', 'invited', 'opened', 'yes', 'no']);
export const RSVP_LABELS = Object.freeze({ not_invited: 'Not invited yet', invited: 'Invited, no reply', opened: 'Opened, no reply', yes: 'Yes', no: 'No' });
// The actor of a seat made by a guest's own Yes (recorded in caChanges and the audit log).
export const RSVP_ACTOR = 'system:rsvp';

// Email to a guest (Tier 2, US-023): a guest's notify.state, tracked apart from their check-in and
// seat (a failed email never changes either). none: nothing sent yet; not_applicable: no address.
export const NOTIFY = Object.freeze(['none', 'not_applicable', 'queued', 'sending', 'sent', 'failed']);
export const NOTIFY_LABELS = Object.freeze({ none: 'No email yet', not_applicable: 'No email address', queued: 'Email waiting to go', sending: 'Email sending', sent: 'Email sent', failed: 'Email failed' });
// invitation: the personal invitation (link, button and QR); rsvp: the reply to a Yes (the table and
// seat reserved, or that the table follows) and a later change of that reserved seat.
export const OUTBOX_KINDS = Object.freeze(['assignment', 'update', 'resend', 'invitation', 'rsvp']);
export const OUTBOX_STATES = Object.freeze(['queued', 'sending', 'sent', 'failed']);

// Every kind of change recorded in caChanges (the history, the sync cursor and the idempotency
// store). A closed set, so a later push transport can reuse the records as they are.
export const CHANGE_TYPES = Object.freeze([
  'event.create', 'event.update', 'room.set', 'setSuperAdmin', 'setFlag', 'importAck', 'import',
  'table.add', 'table.update', 'table.relocate', 'guest.update', 'guest.remove', 'guest.removeMany',
  'checkIn', 'undoCheckIn', 'selfCheckIn', 'assign', 'transfer', 'swap', 'unseat', 'reserve', 'release',
  // Tier 1 (0.72): delegation, the guest page's status tokens and the QR presence key.
  'delegateGuests', 'delegateTables', 'revokeTokens', 'setQrKey',
  // Tier 2 (0.73): walk-ins and substitutes for the Super Administrator to decide, a group sent to
  // the Super Administrator, and a manual email resend (paper reconciliation reuses the commands
  // above, with via: 'reconcile').
  'createUnlisted', 'approve', 'reject', 'substitute', 'refer', 'notify',
  // Invitations (0.74): sent (a new personal link each time), a link revoked, and a guest's reply
  // (seated at once on Yes, by the system actor RSVP_ACTOR).
  'invite', 'revokeInvite', 'inviteOpened', 'rsvp',
  // A guest not on the list adds themselves on the guest page: by name from 0.76 to 0.83.0, and as
  // a walk-in in pick mode (venue QR only) since 0.84.
  'selfRegister',
  // Pick your name (0.84): staff undo every guest page check-in since a time (a phone checking in
  // names that were not its own).
  'undoGuestPage',
  // The guest cancels their own check-in on the guest page while waiting for a table (0.85.4).
  'selfUndoCheckIn',
]);

// The hard limit per table (spec s.1): a table's capacity is 1 to this, whatever an event says.
// 12 since 0.86.1 (10 before). An event's settings.hardLimit records the limit when it was made and
// is not a cap of its own: nothing sets it, so an event made under 10 may seat 12 like a new one.
export const HARD_LIMIT = 12;
