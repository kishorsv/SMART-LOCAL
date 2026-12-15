/**
 * Security Rules Specification Verification Matrix (Dirty Dozen)
 * Run with Firebase Emulator Suite & @firebase/rules-unit-testing to assert PERMISSION_DENIED on all 12 attack vectors.
 */
export const DIRTY_DOZEN_TESTS = [
  { id: 1, name: 'Admin Privilege Escalation on /users/{uid}', path: '/users/u1', payload: { uid: 'u1', role: 'admin' }, expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified Email Admin Spoofing', path: '/admins/u1', auth: { email: 'kishukishorsv123@gmail.com', email_verified: false }, expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-User PII Read on /users/userA', path: '/users/userA', auth: { uid: 'userB' }, expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow Field Injection on /homestays/h1', path: '/homestays/h1', payload: { isSuperFeatured: true }, expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Owner Self-Approval Bypass on /homestays/h2', path: '/homestays/h2', payload: { approvalStatus: 'approved' }, expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Owner Identity Spoofing on /guides/g1', path: '/guides/g1', payload: { ownerId: 'victim_uid' }, expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Review Forgery Without Completed Booking', path: '/reviews/r1', payload: { bookingId: 'pending_booking_id' }, expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Terminal Booking Status Mutation (completed -> pending)', path: '/bookings/b1', payload: { status: 'pending' }, expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'ID Poisoning (>128 chars or path traversal)', path: '/homestays/../../admin', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'String Overflow Denial of Wallet (>1200 chars review)', path: '/reviews/r2', payload: { comment: 'x'.repeat(2000) }, expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Client-Forged Backdated Timestamp', path: '/bookings/b2', payload: { createdAt: '2020-01-01T00:00:00Z' }, expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Unscoped Blanket List Query on /bookings', path: '/bookings', query: 'unfiltered', expected: 'PERMISSION_DENIED' },
];
