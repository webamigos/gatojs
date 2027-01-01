import type { PaginatedResult } from "@/shared/types/common";
import type { AppState, ValueSource } from "../effective-value";

export type AppStateChoice = "default" | AppState;

export type OrganizationChoice = "default" | "on" | "off";

export interface FlagOverview {
  key: string;
  label: string;
  state: AppStateChoice;
  default: boolean;
  organizations: number;
  removeBy: string | null;
  isPastRemoval: boolean;
}

export interface FlagLeftover {
  key: string;
  organizations: number;
}

export interface FlagsOverview {
  flags: FlagOverview[];
  leftovers: FlagLeftover[];
}

export interface FlagOrganization {
  id: string;
  name: string;
  value: OrganizationChoice;
  note: string | null;
  isOn: boolean;
}

export interface FlagDetails extends FlagOverview {
  note: string | null;
  permanent: string | null;
  updatedAt: Date | null;
  updatedBy: string | null;
  list: PaginatedResult<FlagOrganization>;
}

export interface DevtoolsFlag {
  key: string;
  isOn: boolean;
  source: ValueSource;
  removeBy: string | null;
  isPastRemoval: boolean;
}
