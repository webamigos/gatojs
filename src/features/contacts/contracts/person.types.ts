export interface PersonFields {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
}

export interface PersonRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  companies: { id: string; name: string }[];
}

export interface PersonCompany {
  id: string;
  name: string;
  jobTitle: string | null;
  isPrimary: boolean;
}

export interface PersonDetails extends PersonFields {
  id: string;
  version: string;
  name: string | null;
  companies: PersonCompany[];
  entryCount: number;
  archivedAt: Date | null;
  erasedAt: Date | null;
}

export interface CompanyPersonRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  isPrimary: boolean;
}

export interface PersonForReference extends PersonFields {
  id: string;
  name: string;
}
