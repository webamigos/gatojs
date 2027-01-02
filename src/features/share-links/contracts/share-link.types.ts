export type ShareLinkState = "active" | "expired" | "revoked";

export interface ShareLinkRow {
  id: string;
  state: ShareLinkState;
  createdAt: Date;
  createdByName: string | null;
  expiresAt: Date;
  revokedAt: Date | null;
  openings: number;
  lastOpenedAt: Date | null;
}
