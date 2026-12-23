interface RuntimeField {
  name: string;
  kind: "scalar" | "object";
  type: string;
  relationName?: string;
}

function strings(...names: string[]): RuntimeField[] {
  return names.map((name) => ({ name, kind: "scalar", type: "String" }));
}

function numbers(...names: string[]): RuntimeField[] {
  return names.map((name) => ({ name, kind: "scalar", type: "Int" }));
}

function relation(
  name: string,
  type: string,
  relationName: string,
): RuntimeField {
  return { name, kind: "object", type, relationName };
}

export const SHOP_DATA_MODEL: Record<string, { fields: RuntimeField[] }> = {
  Organization: {
    fields: [
      ...strings("id", "slug"),
      relation("members", "Member", "MemberToOrganization"),
      relation("profiles", "Profile", "OrganizationToProfile"),
      relation("customers", "Customer", "CustomerToOrganization"),
      relation("cards", "Card", "CardToOrganization"),
      relation("invoices", "Invoice", "InvoiceToOrganization"),
      relation("schedules", "Schedule", "OrganizationToSchedule"),
      relation("links", "PartnerLink", "own"),
      relation("partnerOf", "PartnerLink", "partner"),
    ],
  },
  User: {
    fields: [
      ...strings("id", "name"),
      relation("accounts", "Account", "AccountToUser"),
      relation("members", "Member", "MemberToUser"),
      relation("profile", "Profile", "ProfileToUser"),
    ],
  },
  Account: {
    fields: [
      ...strings("id", "userId"),
      relation("user", "User", "AccountToUser"),
    ],
  },
  Member: {
    fields: [
      ...strings("id", "organizationId", "role", "userId"),
      relation("organization", "Organization", "MemberToOrganization"),
      relation("user", "User", "MemberToUser"),
    ],
  },
  Profile: {
    fields: [
      ...strings("id", "organizationId", "userId"),
      relation("organization", "Organization", "OrganizationToProfile"),
      relation("user", "User", "ProfileToUser"),
    ],
  },
  Customer: {
    fields: [
      ...strings("id", "organizationId", "name"),
      relation("card", "Card", "CardToCustomer"),
      relation("invoices", "Invoice", "CustomerToInvoice"),
      relation("schedules", "Schedule", "CustomerToSchedule"),
      relation("organization", "Organization", "CustomerToOrganization"),
    ],
  },
  Card: {
    fields: [
      ...strings("id", "organizationId", "customerId"),
      relation("customer", "Customer", "CardToCustomer"),
      relation("organization", "Organization", "CardToOrganization"),
    ],
  },
  Invoice: {
    fields: [
      ...strings("id", "organizationId", "number", "customerId", "scheduleId"),
      relation("customer", "Customer", "CustomerToInvoice"),
      relation("schedule", "Schedule", "InvoiceToSchedule"),
      relation("lines", "InvoiceLine", "InvoiceToInvoiceLine"),
      relation("organization", "Organization", "InvoiceToOrganization"),
    ],
  },
  InvoiceLine: {
    fields: [
      ...strings("id", "invoiceId"),
      relation("invoice", "Invoice", "InvoiceToInvoiceLine"),
    ],
  },
  Schedule: {
    fields: [
      ...strings("id", "organizationId", "customerId"),
      ...numbers("every", "some", "none", "is", "isNot"),
      relation("customer", "Customer", "CustomerToSchedule"),
      relation("invoices", "Invoice", "InvoiceToSchedule"),
      relation("organization", "Organization", "OrganizationToSchedule"),
    ],
  },
  PartnerLink: {
    fields: [
      ...strings("id", "organizationId", "partnerId"),
      relation("organization", "Organization", "own"),
      relation("partner", "Organization", "partner"),
    ],
  },
};

export const SHOP_SCHEMA_TEXT = `model Organization {
  id        String        @id
  slug      String
  members   Member[]
  profiles  Profile[]
  customers Customer[]
  cards     Card[]
  invoices  Invoice[]
  schedules Schedule[]
  links     PartnerLink[] @relation("own")
  partnerOf PartnerLink[] @relation("partner")
}

model User {
  id       String    @id
  name     String
  accounts Account[]
  members  Member[]
  profile  Profile?
}

model Account {
  id     String @id
  userId String
  user   User   @relation(fields: [userId], references: [id])
}

model Member {
  id             String       @id
  organizationId String
  role           String
  userId         String
  organization   Organization @relation(fields: [organizationId], references: [id])
  user           User         @relation(fields: [userId], references: [id])
}

model Profile {
  id             String       @id
  organizationId String
  userId         String?      @unique
  organization   Organization @relation(fields: [organizationId], references: [id])
  user           User?        @relation(fields: [userId], references: [id])
}

model Customer {
  id             String       @id
  organizationId String
  name           String
  card           Card?
  invoices       Invoice[]
  schedules      Schedule[]
  organization   Organization @relation(fields: [organizationId], references: [id])
}

model Card {
  id             String       @id
  organizationId String
  customerId     String?      @unique
  customer       Customer?    @relation(fields: [customerId], references: [id])
  organization   Organization @relation(fields: [organizationId], references: [id])
}

model Invoice {
  id             String        @id
  organizationId String
  number         String
  customerId     String?
  scheduleId     String?
  customer       Customer?     @relation(fields: [customerId], references: [id])
  schedule       Schedule?     @relation(fields: [scheduleId], references: [id])
  lines          InvoiceLine[]
  organization   Organization  @relation(fields: [organizationId], references: [id])
}

model InvoiceLine {
  id        String  @id
  invoiceId String
  invoice   Invoice @relation(fields: [invoiceId], references: [id])
}

model Schedule {
  id             String       @id
  organizationId String
  customerId     String
  every          Int
  some           Int
  none           Int
  is             Int
  isNot          Int
  customer       Customer     @relation(fields: [customerId], references: [id])
  invoices       Invoice[]
  organization   Organization @relation(fields: [organizationId], references: [id])
}

model PartnerLink {
  id             String       @id
  organizationId String
  partnerId      String
  organization   Organization @relation("own", fields: [organizationId], references: [id])
  partner        Organization @relation("partner", fields: [partnerId], references: [id])
}
`;
