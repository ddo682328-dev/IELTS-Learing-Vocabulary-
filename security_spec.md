# EchoVocab Security Specification (Phase 0)

## 1. Data Invariants

1. **PII Isolation (`users/{userId}`)**: A user profile contains PII (`email`, `displayName`). Only the authenticated owner (`request.auth.uid == userId`) can read or modify their own profile. Blanket listing of `/users` is strictly denied (`allow list: if false`).
2. **Master Gate (`users/{userId}/words/{wordId}` & `users/{userId}/sessions/{sessionId}`)**: Subcollection documents can only be created or updated if the parent `/users/{userId}` document exists and belongs to `request.auth.uid` with a verified email (`request.auth.token.email_verified == true`).
3. **Immutable Fields**: `createdAt`, `email`, and `seeded` on `UserProfile` and `createdAt` on `VocabWord` can never be changed after creation.
4. **Temporal Integrity**: `createdAt`, `updatedAt`, and `completedAt` must equal `request.time` (server timestamps).
5. **Append-Only Session Logs**: Completed `StudySession` documents under `users/{userId}/sessions/{sessionId}` cannot be updated or deleted once created.
6. **Strict Schema & Volumetric Bounds**: All strings enforce exact `maxLength` bounds from `firebase-blueprint.json`; all arrays enforce `.size() <= MAX` and first-element type validation; document IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars); unknown shadow fields are rejected via `keys().hasOnly(...)`.

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Malicious Payload / Action | Expected Outcome |
|---|--------------|-------------|----------------------------|------------------|
| 1 | Unauthenticated Read | `GET /users/alice` | No auth token | `PERMISSION_DENIED` |
| 2 | Cross-User PII Read | `GET /users/alice` | Signed in as `bob` | `PERMISSION_DENIED` |
| 3 | User Enumeration List | `LIST /users` | Signed in as `alice` | `PERMISSION_DENIED` |
| 4 | Unverified Email Write | `CREATE /users/alice` | `email_verified: false` | `PERMISSION_DENIED` |
| 5 | Shadow Field Injection | `CREATE /users/alice` | `{ ..., isAdmin: true }` | `PERMISSION_DENIED` |
| 6 | Client Timestamp Spoof | `CREATE /users/alice` | `{ ..., createdAt: "2020-01-01" }` | `PERMISSION_DENIED` |
| 7 | Immutable Field Mutation | `UPDATE /users/alice` | Mutating `email` or `createdAt` | `PERMISSION_DENIED` |
| 8 | Orphaned Word Write | `CREATE /users/newUser/words/w1` | Parent `/users/newUser` does not exist | `PERMISSION_DENIED` |
| 9 | Path ID Poisoning | `CREATE /users/alice/words/bad..id!` | Invalid characters / `>128` chars | `PERMISSION_DENIED` |
| 10 | String Exhaustion (DoW) | `CREATE /users/alice/words/w1` | `term` with 500 chars (`>100` limit) | `PERMISSION_DENIED` |
| 11 | Invalid Status Enum | `UPDATE /users/alice/words/w1` | `status: "hacked_master"` | `PERMISSION_DENIED` |
| 12 | Session History Tampering | `UPDATE /users/alice/sessions/s1` | Altering `score` to `100` after creation | `PERMISSION_DENIED` |
