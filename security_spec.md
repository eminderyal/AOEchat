# Security Specification — Cadence Chat Rooms

## 1. Data Invariants
1. A `UserProfile` document at `/users/{userId}` can only be read (`get`), created, or updated by the verified user whose `request.auth.uid == userId`. Collection listing on `/users` is strictly forbidden.
2. A `ChatRoom` document at `/rooms/{roomId}` must always have `maxGuests == 10`, `0 <= guestCount <= 10`, and `hostId == request.auth.uid` on creation.
3. A `RoomGuest` document at `/rooms/{roomId}/guests/{guestId}` can only be created when `guestId == request.auth.uid`, `hostId != request.auth.uid`, `isOpen == true`, `guestCount < 10`, and `/rooms/{roomId}.guestCount` increments atomically by `+1` via `getAfter` / `existsAfter`.
4. A `RoomMessage` document at `/rooms/{roomId}/messages/{messageId}` can only be created by the room's host (`senderRole == 'host'`) or a currently joined guest (`senderRole == 'guest'`).
5. All document IDs must match `^[a-zA-Z0-9_\-]+$`, and all timestamps must match `request.time` at write time.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read/write**: `request.auth == null` reading `/rooms/RM-1234`.
2. **Unverified email write**: `request.auth.token.email_verified == false` creating a room or message.
3. **Cross-user profile hijack**: Authenticated `u2` writing `/users/u1`.
4. **Exceeding 10-guest room capacity**: Creating `/rooms/RM-1234/guests/u12` when `guestCount == 10`.
5. **Non-atomic guest join**: Creating `/rooms/RM-1234/guests/u2` without incrementing `/rooms/RM-1234.guestCount`.
6. **Shadow field injection**: Creating a `ChatRoom` or `UserProfile` with `isAdmin: true`.
7. **Document ID poisoning**: Creating `/rooms/bad$room..id` or a 200-char ID.
8. **Host joining own room as guest**: Host `u1` creating `/rooms/RM-1234/guests/u1`.
9. **Client-forged timestamp**: Creating a room or message with a backdated `createdAt`.
10. **Non-member message injection**: User `u99` (neither host nor guest) creating `/rooms/RM-1234/messages/m1`.
11. **Guest spoofing host role**: Joined guest `u2` creating a message with `senderRole: "host"`.
12. **Locked room join**: Creating `/rooms/RM-1234/guests/u3` when `isOpen == false`.
