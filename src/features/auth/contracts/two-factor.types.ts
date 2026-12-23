export type TwoFactorState =
  | { status: "needs-password" }
  | { status: "off" }
  | { status: "on"; remainingBackupCodes: number };
