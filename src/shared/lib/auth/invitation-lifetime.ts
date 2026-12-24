// WHY: src/shared/lib/auth/index.ts sets no invitationExpiresIn, so better-auth uses its own default for its invitations.
export const BETTER_AUTH_DEFAULT_INVITATION_LIFETIME_MS = 48 * 60 * 60 * 1000;
