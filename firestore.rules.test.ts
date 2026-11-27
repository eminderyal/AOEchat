/**
 * Security Rules Specification & Dirty Dozen Verification Cases
 * Target: firestore.rules
 *
 * Run against Firebase Emulator Suite (@firebase/rules-unit-testing) when testing locally.
 */

export const DIRTY_DOZEN_SECURITY_CASES = [
  {
    name: "01. Unauthenticated read on /users/{uid}/sessions/{sid}",
    auth: null,
    operation: "get",
    path: "/users/user_1/sessions/sess_1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "02. Unverified email write on /users/{uid}/sessions/{sid}",
    auth: { uid: "user_1", email_verified: false },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "03. Cross-user session write hijack",
    auth: { uid: "user_2", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    payload: { userId: "user_2" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "04. Identity spoofing on userId field",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    payload: { userId: "user_2" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "05. Shadow field injection (isAdmin: true) on UserProfile",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1",
    payload: { uid: "user_1", isAdmin: true },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "06. Document ID poisoning (invalid characters)",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/invalid$id",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "07. System instruction length overflow (> 4000 chars)",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    payload: { systemInstructionLength: 10000 },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "08. Invalid voiceName enum value",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    payload: { voiceName: "UnauthorizedVoice" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "09. Client-forged createdAt timestamp instead of request.time",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/sess_1",
    payload: { createdAt: "2020-01-01T00:00:00Z" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "10. Immutable createdAt or userId mutation on update",
    auth: { uid: "user_1", email_verified: true },
    operation: "update",
    path: "/users/user_1/sessions/sess_1",
    payload: { userId: "user_2" },
    expected: "PERMISSION_DENIED",
  },
  {
    name: "11. Orphaned transcript turn write without parent session",
    auth: { uid: "user_1", email_verified: true },
    operation: "create",
    path: "/users/user_1/sessions/missing_sess/turns/turn_1",
    expected: "PERMISSION_DENIED",
  },
  {
    name: "12. Blanket collection list on /users or cross-user sessions",
    auth: { uid: "user_2", email_verified: true },
    operation: "list",
    path: "/users/user_1/sessions",
    expected: "PERMISSION_DENIED",
  },
] as const;
