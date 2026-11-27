/**
 * Security Rules Specification & Dirty Dozen Verification Cases
 * Target: firestore.rules
 */

export const DIRTY_DOZEN_SECURITY_CASES = [
  {
    name: "01. Unauthenticated read on /rooms/{roomId}",
    auth: null,
    operation: "get",
    path: "/rooms/RM-123456",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "02. Unverified email write on /rooms/{roomId}",
    auth: { uid: "user_1", email_verified: false },
    operation: "create",
    path: "/rooms/RM-123456",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "03. Cross-user profile write hijack",
    auth: { uid: "user_2", email_verified: true },
    operation: "create",
    path: "/users/user_1",
    payload: { uid: "user_2" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "04. Exceeding 10-guest room capacity",
    auth: { uid: "user_11", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/guests/user_11",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "05. Non-atomic guest join without incrementing guestCount",
    auth: { uid: "user_2", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/guests/user_2",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "06. Shadow field injection (isAdmin: true) on UserProfile",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1",
    payload: { uid: "user_1", isAdmin: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "07. Document ID poisoning (invalid characters)",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/rooms/invalid$id",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "08. Host joining own room as guest",
    auth: { uid: "host_1", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/guests/host_1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "09. Client-forged createdAt timestamp instead of request.time",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456",
    payload: { createdAt: "2020-01-01T00:00:00Z" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "10. Non-member message injection",
    auth: { uid: "outsider_1", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/messages/msg_1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "11. Guest spoofing host senderRole on message",
    auth: { uid: "guest_1", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/messages/msg_1",
    payload: { senderRole: "host" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "12. Joining a locked room (isOpen == false)",
    auth: { uid: "user_3", email_verified: true },
    operation: "create",
    path: "/rooms/RM-123456/guests/user_3",
    expected: "PERMISSION_DENIED",
  },
] as const;
