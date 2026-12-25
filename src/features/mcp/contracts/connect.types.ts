export interface Connection {
  sessionId: string;
  userId: string;
  clientId: string;
}

export interface ConnectOrganization {
  id: string;
  name: string;
}

export interface OrganizationOption extends ConnectOrganization {
  mayConnect: boolean;
}

export interface PickerDetails {
  clientName: string | null;
  organizations: OrganizationOption[];
}

export type DesktopApp = "Cursor";

export interface ConsentDetails {
  clientName: string | null;
  redirectHost: string;
  desktopApp: DesktopApp | null;
  runsOnThisComputer: boolean;
  organization: ConnectOrganization;
  email: string;
}

export interface ConnectedApp {
  clientId: string;
  clientName: string | null;
  redirectHost: string | null;
  desktopApp: DesktopApp | null;
  scopes: string[];
  connectedAt: Date;
  lastUsedAt: Date | null;
}

export type ConnectRefusal =
  "impersonating" | "expired" | "not-allowed" | "no-organization";
