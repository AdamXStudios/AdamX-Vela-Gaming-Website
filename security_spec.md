# adamx Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Only authenticated users with `request.auth.token.email_verified == true` may access any Firestore document.
2. PII (`email` in `/users/{uid}`, `/whitelist/{emailKey}`, `/appeals/{appealId}`, `/auditLogs/{logId}`) is strictly isolated: regular users may only read their own record; only verified admins/moderators may list directory records.
3. Users cannot self-assign `role: "admin"` or `role: "moderator"`, cannot self-whitelist, and cannot clear their own `bans`, `banReason`, or `banExpiresAt`.
4. Moderators cannot modify or ban admins and cannot grant/revoke admin roles.
5. Every `create` enforces `hasAll` + `hasOnly` + server timestamps (`request.time`); every `update` enforces `isValid[Entity](incoming())`, immutable fields (`uid`, `email`, `createdAt`/`joinedAt`), and `affectedKeys().hasOnly(...)`.
6. Audit logs (`/auditLogs/{logId}`) are strictly append-only (no `update` or `delete` even for admins).
7. All document IDs are validated with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and all strings and lists enforce explicit `.size()` bounds.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. **Self-Privilege Escalation on Create (`users/{uid}`)**: `{ uid: "u1", email: "user@example.com", role: "admin", whitelisted: true, ... }` by non-admin.
2. **Self-Unban on Update (`users/{uid}`)**: `{ bans: { full: false, search: false, ... }, banReason: "", updatedAt: serverTimestamp() }` by banned user.
3. **Ghost / Shadow Field Injection (`users/{uid}`)**: Adding `{ isSuperAdmin: true }` alongside valid fields on create or update.
4. **Unverified Email Spoofing (`admins/{uid}`)**: Token with `email: "adamfavipad@gmail.com"` and `email_verified: false`.
5. **Cross-User PII Read (`users/{otherUid}`)**: Regular user attempting `get` or `list` on `/users`.
6. **Cross-User Whitelist Read (`whitelist/{otherKey}`)**: Regular user attempting `get` on another user's email key or `list` on `/whitelist`.
7. **Moderator Banning Admin (`users/{adminUid}`)**: Moderator attempting to set `bans.full = true` on a user whose `role == "admin"`.
8. **Audit Log Tampering (`auditLogs/{id}`)**: Admin or user attempting `update` or `delete` on an existing audit log entry.
9. **Client-Forged Timestamp (`updates/{id}`)**: Posting an update with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
10. **ID Poisoning (`updates/{id}`)**: Creating a document with a 200-character ID or special characters (`../admins/u1`).
11. **Value Poisoning / Oversight (`siteConfig/filters`)**: Writing `blockedDomains` with 500 entries (exceeds max 100) or non-string entries.
12. **Appeal Status Forgery (`appeals/{id}`)**: User creating an appeal with `status: "approved"` or updating their own appeal status to `"approved"`.
13. **Unauthorized Poll Creation (`polls/{pollId}`)**: Non-staff member attempting to create, edit, pin, close, or delete a poll document.
14. **Vote Tampering on Closed Poll (`polls/{pollId}/votes/{voterKey}`)**: Member attempting to cast or change a vote after `status == "closed"`, after `closesAt` has elapsed, or changing a vote when `allowVoteChange == false`.
15. **Option Mutation After Launch (`polls/{pollId}`)**: Attempting to modify `options` or inject ghost fields on an existing poll update.
16. **Owner Vote Spoofing (`polls/{pollId}/votes/adamfavipad_gmail_com`)**: Unverified client attempting to cast a vote under the Owner's `voterKey` without Google-verified Owner auth.
17. **Non-Staff Reading Private Poll Feedback (`polls/{pollId}/feedback/{voterKey}`)**: Regular member or unauthenticated client attempting `get` or `list` on `/polls/{pollId}/feedback` (must be strictly restricted to verified staff).
18. **Oversized or Malformed Follow-Up Feedback (`polls/{pollId}/feedback/{voterKey}`)**: Submitting more than 4 follow-up answers, an answer exceeding 600 characters, or shadow fields on feedback create/update.
19. **Support Ticket Status & Assignment Forgery (`supportTickets/{ticketId}`)**: Non-staff user creating a ticket with `status: "in_progress"` or non-empty `assignedStaffUid`/`assignedStaffName`, or modifying `assignedStaffName`/`summary` on update.
20. **Terminal Resolved Ticket Mutation (`supportTickets/{ticketId}`)**: Non-staff user attempting to update or post new messages into a ticket whose `status == "resolved"` (terminal state locking).
21. **Staff Impersonation in Ticket Thread (`supportTickets/{ticketId}/messages/{messageId}`)**: Non-staff user attempting to create a message with `senderType: "staff"` or `senderRole: "Admin"`/`"Mod"`, or attempting to edit/delete an existing ticket message.
22. **Orphaned Ticket Message (`supportTickets/{missingId}/messages/{messageId}`)**: Creating a ticket message under a nonexistent parent ticket ID (Master Gate `exists()` check).




## Nuke Panel (`nukeDirectives/{targetKey}`) Security Addendum

### Data Invariants
1. Only verified Administrators (`isAdmin()`) may read, list, create, update, or delete any document in `nukeDirectives/{targetKey}` (Pillar 6 PII isolation — contains `targetEmail` and `targetName`).
2. The bootstrapped Owner key (`adamfavipad_gmail_com`) can NEVER be created or updated as a `nukeDirectives` target.
3. All mode fields (`iconPack`, `scriptMode`, `forceTrapScreen`, `inputJammer`, `visualChaos`) are strictly constrained to static enum allowlists. No raw JavaScript or HTML strings are ever accepted or stored.
4. `updatedAt` must strictly equal `request.time` (temporal integrity), and all string fields enforce explicit `.size()` caps (`trapMessage <= 200`, `targetName <= 120`, `targetEmail <= 320`, `updatedBy <= 120`).

### Dirty Dozen Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Non-admin authenticated user attempting `get` or `list` on `/nukeDirectives/__all__` (PII & admin-only isolation).
2. Moderator (non-admin) attempting to create `/nukeDirectives/__all__`.
3. Admin attempting to target `adamfavipad_gmail_com` (`targetKey == 'adamfavipad_gmail_com'`).
4. Shadow field injection (`{ ..., extraCode: "alert(1)" }`) rejected by `keys().hasOnly(...)`.
5. Invalid enum value in `scriptMode` (`"custom_eval"`) rejected by `in [...]` allowlist.
6. Invalid enum value in `iconPack` (`"<svg>..."`) rejected by `in [...]` allowlist.
7. Oversized `trapMessage` (201+ chars) rejected by `.size() <= 200`.
8. Negative or huge `wipeLocalNonce` (`-5` or `999999999`) rejected by range check `0..1000000`.
9. Client-forged `updatedAt` timestamp rejected by `incoming().updatedAt == request.time`.
10. Unverified email admin spoof (`email_verified: false`) rejected by `isAdmin()`.
11. Path ID poisoning (`targetKey = "../admins/foo"`) rejected by `isValidId(targetKey)`.
12. Mutating immutable `targetKey` during update rejected by `incoming().targetKey == existing().targetKey` and `affectedKeys().hasOnly(...)`.
