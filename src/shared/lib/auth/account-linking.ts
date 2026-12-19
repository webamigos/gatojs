export const ACCOUNT_OPTIONS = {
  encryptOAuthTokens: true,
  accountLinking: {
    enabled: true,
    trustedProviders: [] as string[],
    requireLocalEmailVerified: true,
    allowDifferentEmails: false,
    updateUserInfoOnLink: false,
    allowUnlinkingAll: false,
  },
} as const;

export const WITHOUT_ID_TOKEN = { data: { idToken: null } };
