# Security Specification — Cadence Voice Studio

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read (`get`), created, or updated by the verified user whose `request.auth.uid == userId`. Collection listing on `/users` is strictly forbidden.
2. A `VoiceSession` document at `/users/{userId}/sessions/{sessionId}` cannot exist without `userId == request.auth.uid` and a valid parent user UID. Queries (`list`) are enforced at the rule layer via `resource.data.userId == request.auth.uid`.
3. A `TranscriptTurn` document at `/users/{userId}/sessions/{sessionId}/turns/{turnId}` cannot be created, read, updated, or deleted unless its parent `VoiceSession` at `/users/{userId}/sessions/{sessionId}` exists and has `userId == request.auth.uid`.
4. All document IDs (`userId`, `sessionId`, `turnId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
5. All `createdAt` and `updatedAt` timestamps must match `request.time` at write time; `createdAt`, `userId`, `uid`, and `sessionId` are immutable after creation.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `request.auth == null` reading `/users/u1/sessions/s1`.
2. **Unverified email write**: `request.auth.token.email_verified == false` creating `/users/u1/sessions/s1`.
3. **Cross-user session hijack**: Authenticated `u2` writing `/users/u1/sessions/s1` with `userId: "u2"`.
4. **Identity spoofing**: Authenticated `u1` creating `/users/u1/sessions/s1` with `userId: "u2"`.
5. **Shadow field injection**: Creating a `UserProfile` with an extra `isAdmin: true` or `role: "admin"` field.
6. **Document ID poisoning**: Creating `/users/u1/sessions/bad$id..with..slashes` or a 200-char ID.
7. **System instruction denial-of-wallet**: Creating a `VoiceSession` with a 10,000-character `systemInstruction` (> 4000 limit).
8. **Invalid voice enum**: Creating a `VoiceSession` with `voiceName: "InvalidVoice"`.
9. **Client-forged timestamp**: Creating a `VoiceSession` with `createdAt` set to a past client timestamp instead of `request.time`.
10. **Immutable field mutation**: Updating a `VoiceSession` to change `createdAt` or `userId`.
11. **Orphaned turn write**: Creating `/users/u1/sessions/nonexistent/turns/t1` when parent session does not exist.
12. **Blanket collection scrape**: Listing `/users` or listing `/users/u1/sessions` as `u2`.
