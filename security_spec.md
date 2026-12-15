# Security Specification — Smart Local Tourism Business Portal

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}` stores email and phone; only `userId == request.auth.uid` or a verified Admin may read or update it.
2. **No Self-Assigned Admin**: Users may create `/users/{userId}` only with `role` in `['tourist', 'owner']`. Admin privileges come exclusively from `/admins/{uid}` or bootstrapped verified admin email `kishukishorsv123@gmail.com` (`email_verified == true`).
3. **Approval Gate**: Non-admin business owners create listings (`destinations`, `homestays`, `guides`, `experiences`) with `approvalStatus == 'pending'` only; only Admins can transition `approvalStatus` to `'approved'` or `'rejected'`.
4. **Booking Ownership & Terminal Lock**: A booking is readable only by its `userId`, its `ownerId`, or an Admin. Once `status` reaches `'cancelled'` or `'completed'`, non-admin updates are strictly blocked.
5. **Verified Review Invariant**: A review in `/reviews/{reviewId}` can ONLY be created when `/bookings/{bookingId}` exists, belongs to `request.auth.uid`, has `status == 'completed'`, and matches `listingId`.
6. **Temporal Integrity**: `createdAt` must equal `request.time` on creation and remain immutable on updates; `updatedAt` must equal `request.time` on updates.

## 2. The "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. **Admin Privilege Escalation**: `POST /users/{uid}` with `{ role: "admin" }`.
2. **Email Spoofing**: Request with `email: "kishukishorsv123@gmail.com"` and `email_verified: false`.
3. **Cross-User PII Read**: User B calling `get /users/userA`.
4. **Shadow Field Injection**: `POST /homestays/{id}` with extra undocumented key `{ isSuperFeatured: true }`.
5. **Self-Approving Listing**: Business owner creating `/homestays/{id}` with `{ approvalStatus: "approved" }`.
6. **Owner Spoofing**: User A creating `/guides/{id}` with `{ ownerId: "userB" }`.
7. **Unverified Review Forgery**: User A creating `/reviews/{id}` referencing a `pending` booking (not `completed`).
8. **Terminal Booking Mutation**: Tourist updating a `completed` booking back to `pending`.
9. **ID Poisoning**: Document ID containing 200+ characters or illegal symbols `../admin`.
10. **Denial of Wallet String Overflow**: Submitting a 10,000-character `comment` in `/reviews/{id}`.
11. **Backdated Timestamp**: Creating `/bookings/{id}` with client-forged `createdAt` instead of `request.time`.
12. **Blanket List Scraping**: User B calling `list /bookings` without scoping to `userId == uid` or `ownerId == uid`.
