# SignalsAI Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Admin Authority**: Only verified `nuno.revez@gmail.com` (`email_verified == true`) or UIDs recorded in `/admins/{uid}` hold Admin privileges.
2. **Self-Registration Guard**: A client creating `/users/{uid}` MUST set `uid == request.auth.uid`, `role == 'client'`, `status == 'pending'`, and server timestamps (`createdAt == request.time`, `updatedAt == request.time`). Self-elevation to `admin` or `approved` is strictly denied.
3. **Private cTrader Isolation**: `/users/{userId}/private/config` is readable and writable ONLY by `request.auth.uid == userId` when parent `/users/{userId}` exists and is `approved` (or user `isAdmin()`). No other client or user can ever read or modify another user's cTrader credentials.
4. **Master Gate on Trades**: `/users/{userId}/trades/{tradeId}` requires parent `/users/{userId}` to exist with `status == 'approved'` (or `isAdmin()`), `ownerId == request.auth.uid`, and valid schema boundaries.
5. **PII Isolation**: No blanket `isSignedIn()` reads on `/users/{userId}`. Only `isOwner(userId) || isAdmin()` can read a profile, and only `isAdmin()` can list `/users`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Admin Escalation on Create**: Client registers `/users/{uid}` with `{ role: 'admin', status: 'approved' }`.
2. **Self-Approval on Update**: Pending client updates `/users/{uid}` with `{ status: 'approved', updatedAt: serverTimestamp() }`.
3. **Shadow Field Injection**: Client creates `/users/{uid}` with extra ghost field `{ isVip: true }`.
4. **Email Spoofing Attack**: Unverified account (`email_verified: false`) claims `email: 'nuno.revez@gmail.com'` to list `/users`.
5. **Cross-User PII Read**: Client B attempts `get(/users/clientA)`.
6. **Cross-User Private Config Read**: Client B attempts `get(/users/adminUid/private/config)` to steal cTrader Client Secret / Access Token.
7. **Unapproved Client Config Write**: Client with `status: 'pending'` attempts to write `/users/{uid}/private/config`.
8. **Suspended Client Trade Write**: Client with `status: 'suspended'` attempts to create `/users/{uid}/trades/t1`.
9. **OwnerId Spoofing on Trade**: Approved client writes `/users/{uid}/trades/t1` with `{ ownerId: 'otherUid' }`.
10. **ID Poisoning Attack**: Client writes to `/users/{uid}/trades/<200-char-junk-id>`.
11. **Value Poisoning / Denial of Wallet**: Client writes `ctraderAccessToken` with a 5,000-character string or `notes` > 300 chars.
12. **Client-Forged Timestamp**: Client creates `/users/{uid}` with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
