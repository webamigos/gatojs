import type { SelectOption } from "@/shared/lib/options/select-option";

export interface CompanyFields {
  name: string;
  country: string | null;
  identifierType: string | null;
  identifierValue: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  ownerId: string | null;
  groupId: string | null;
}

export interface CompanyRow {
  id: string;
  name: string;
  identifierValue: string | null;
  city: string | null;
  groupName: string | null;
  ownerName: string | null;
}

export interface CompanyDetails extends CompanyFields {
  id: string;
  version: string;
  owner: SelectOption | null;
  group: SelectOption | null;
  archivedAt: Date | null;
  duplicateOf: { id: string; name: string } | null;
}

export interface CompanyForReference extends Omit<CompanyFields, "ownerId"> {
  id: string;
}
