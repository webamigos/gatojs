interface RuntimeField {
  name: string;
  kind: "scalar" | "object";
  type: string;
  relationName?: string;
}

function strings(...names: string[]): RuntimeField[] {
  return names.map((name) => ({ name, kind: "scalar", type: "String" }));
}

function relation(
  name: string,
  type: string,
  relationName: string,
): RuntimeField {
  return { name, kind: "object", type, relationName };
}

export const KEYS_DATA_MODEL: Record<string, { fields: RuntimeField[] }> = {
  Organization: {
    fields: [
      ...strings("id", "name", "region"),
      ...strings("mainSlotId", "favoriteSlotId", "parentId", "groupId"),
      relation("members", "Member", "MemberToOrganization"),
      relation("customers", "Customer", "CustomerToOrganization"),
      relation("dataKey", "DataKey", "DataKeyToOrganization"),
      relation("links", "PartnerLink", "own"),
      relation("partnerOf", "PartnerLink", "partner"),
      relation("slots", "Slot", "own"),
      relation("heldSlot", "Slot", "holder"),
      relation("perk", "Perk", "OrganizationToPerk"),
      relation("referrals", "Referral", "OrganizationToReferral"),
      relation("loans", "Loan", "LoanToOrganization"),
      relation("branches", "Branch", "BranchToOrganization"),
      relation("labels", "Label", "LabelToOrganization"),
      relation("someOf", "Operator", "some"),
      relation("everyOf", "Operator", "every"),
      relation("noneOf", "Operator", "none"),
      relation("isOf", "Operator", "is"),
      relation("isNotOf", "Operator", "isNot"),
      relation("mainSlot", "Slot", "mainSlot"),
      relation("favoriteSlot", "Slot", "favorite"),
      relation("parent", "Organization", "tree"),
      relation("child", "Organization", "tree"),
      relation("group", "Organization", "group"),
      relation("grouped", "Organization", "group"),
      relation("memos", "Memo", "MemoToOrganization"),
    ],
  },
  Member: {
    fields: [
      ...strings("id", "organizationId", "role"),
      relation("organization", "Organization", "MemberToOrganization"),
    ],
  },
  DataKey: {
    fields: [
      ...strings("organizationId", "wrappedKey"),
      relation("organization", "Organization", "DataKeyToOrganization"),
    ],
  },
  PartnerLink: {
    fields: [
      ...strings("id", "organizationId", "partnerId"),
      relation("organization", "Organization", "own"),
      relation("partner", "Organization", "partner"),
    ],
  },
  Slot: {
    fields: [
      ...strings("id", "organizationId", "holderId"),
      relation("organization", "Organization", "own"),
      relation("holder", "Organization", "holder"),
      relation("mainOf", "Organization", "mainSlot"),
      relation("favoriteOf", "Organization", "favorite"),
    ],
  },
  OrgProfile: {
    fields: [
      ...strings("id"),
      relation("contacts", "Contact", "ContactToOrgProfile"),
      relation("badge", "Badge", "BadgeToOrgProfile"),
    ],
  },
  Contact: {
    fields: [
      ...strings("id", "organizationId"),
      relation("profile", "OrgProfile", "ContactToOrgProfile"),
    ],
  },
  Badge: {
    fields: [
      ...strings("id", "organizationId"),
      relation("profile", "OrgProfile", "BadgeToOrgProfile"),
    ],
  },
  Memo: {
    fields: [
      ...strings("id", "keeperId"),
      relation("keeper", "Organization", "MemoToOrganization"),
    ],
  },
  Perk: {
    fields: [
      ...strings("id", "organizationId", "holderId"),
      relation("holder", "Organization", "OrganizationToPerk"),
    ],
  },
  Referral: {
    fields: [
      ...strings("id", "organizationId", "partnerId"),
      relation("partner", "Organization", "OrganizationToReferral"),
    ],
  },
  Loan: {
    fields: [
      ...strings("id", "organizationId", "lenderorganizationId"),
      relation("lender", "Organization", "LoanToOrganization"),
    ],
  },
  Branch: {
    fields: [
      ...strings("id", "organizationId", "region"),
      relation("organization", "Organization", "BranchToOrganization"),
    ],
  },
  Label: {
    fields: [
      ...strings("id", "organizationId"),
      relation("organizations", "Organization", "LabelToOrganization"),
    ],
  },
  Customer: {
    fields: [
      ...strings("id", "organizationId", "name"),
      relation("organization", "Organization", "CustomerToOrganization"),
      relation("detail", "Detail", "CustomerToDetail"),
      relation("undefined", "Invoice", "CustomerToInvoice"),
    ],
  },
  Detail: {
    fields: [
      ...strings("id", "customerId"),
      relation("customer", "Customer", "CustomerToDetail"),
    ],
  },
  Invoice: {
    fields: [
      ...strings("id", "organizationId", "customerId"),
      relation("customer", "Customer", "CustomerToInvoice"),
    ],
  },
  Operator: {
    fields: [
      ...strings("id", "organizationId", "name"),
      relation("some", "Organization", "some"),
      relation("every", "Organization", "every"),
      relation("none", "Organization", "none"),
      relation("is", "Organization", "is"),
      relation("isNot", "Organization", "isNot"),
      relation("uses", "OperatorUse", "OperatorToOperatorUse"),
    ],
  },
  OperatorUse: {
    fields: [
      ...strings("id", "organizationId", "operatorId"),
      relation("operator", "Operator", "OperatorToOperatorUse"),
    ],
  },
  User: {
    fields: [
      ...strings("id", "name"),
      relation("boxes", "Box", "main"),
      relation("box", "Box", "single"),
      relation("profile", "Profile", "main"),
    ],
  },
  Box: {
    fields: [
      ...strings("id", "organizationId", "singleId", "listedId"),
      relation("single", "User", "single"),
      relation("listed", "User", "main"),
    ],
  },
  Profile: {
    fields: [
      ...strings("id", "organizationId", "userId"),
      relation("user", "User", "main"),
    ],
  },
};

const MODEL_TEXTS: readonly string[] = [
  `model Organization {
  id        String        @id
  name      String
  region    String
  members   Member[]
  customers Customer[]
  dataKey   DataKey?
  links     PartnerLink[] @relation("own")
  partnerOf PartnerLink[] @relation("partner")
  slots     Slot[]        @relation("own")
  heldSlot  Slot?         @relation("holder")
  perk      Perk?
  referrals Referral[]
  loans     Loan[]
  branches  Branch[]
  labels    Label[]
  someOf    Operator[]    @relation("some")
  everyOf   Operator[]    @relation("every")
  noneOf    Operator[]    @relation("none")
  isOf      Operator[]    @relation("is")
  isNotOf   Operator[]    @relation("isNot")

  mainSlotId     String?        @unique
  favoriteSlotId String?
  parentId       String?        @unique
  groupId        String?
  mainSlot       Slot?          @relation("mainSlot", fields: [mainSlotId], references: [id])
  favoriteSlot   Slot?          @relation("favorite", fields: [favoriteSlotId], references: [id])
  parent         Organization?  @relation("tree", fields: [parentId], references: [id])
  child          Organization?  @relation("tree")
  group          Organization?  @relation("group", fields: [groupId], references: [id])
  grouped        Organization[] @relation("group")
  memos          Memo[]

  @@unique([id, region])
}`,
  `model Member {
  id             String       @id
  organizationId String
  role           String
  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
}`,
  `model DataKey {
  organizationId String       @id
  wrappedKey     String
  organization   Organization @relation(fields: [organizationId], references: [id])
}`,
  `model PartnerLink {
  id             String       @id
  organizationId String
  partnerId      String
  organization   Organization @relation("own", fields: [organizationId], references: [id])
  partner        Organization @relation("partner", fields: [partnerId], references: [id])
}`,
  `model Slot {
  id             String        @id
  organizationId String
  holderId       String?       @unique
  organization   Organization  @relation("own", fields: [organizationId], references: [id])
  holder         Organization? @relation("holder", fields: [holderId], references: [id])
  mainOf         Organization? @relation("mainSlot")
  favoriteOf     Organization[] @relation("favorite")
}`,
  `model OrgProfile {
  id       String    @id
  contacts Contact[]
  badge    Badge?
}`,
  `model Contact {
  id             String     @id
  organizationId String
  profile        OrgProfile @relation(fields: [organizationId], references: [id])
}`,
  `model Badge {
  id             String     @id
  organizationId String     @unique
  profile        OrgProfile @relation(fields: [organizationId], references: [id])
}`,
  `model Memo {
  id       String       @id
  keeperId String
  keeper   Organization @relation(fields: [keeperId], references: [id])
}`,
  `model Perk {
  id             String        @id
  organizationId String
  holderId       String?       @unique
  holder         Organization? @relation(fields: [holderId], references: [id])
}`,
  `model Referral {
  id             String        @id
  organizationId String
  partnerId      String?
  partner        Organization? @relation(fields: [partnerId], references: [id], map: "fields: [organizationId]")
}`,
  `model Loan {
  id                   String        @id
  organizationId       String
  lenderorganizationId String?
  lender               Organization? @relation(fields: [lenderorganizationId], references: [id])
}`,
  `model Branch {
  id             String       @id
  organizationId String
  region         String
  organization   Organization @relation(fields: [organizationId, region], references: [id, region])
}`,
  `model Label {
  id             String         @id
  organizationId String
  organizations  Organization[]
}`,
  `model Customer {
  id             String       @id
  organizationId String
  name           String
  organization   Organization @relation(fields: [organizationId], references: [id])
  detail         Detail?
  undefined      Invoice[]
}`,
  `model Detail {
  id         String    @id
  customerId String?   @unique
  customer   Customer? @relation(fields: [customerId], references: [id])
}`,
  `model Invoice {
  id             String   @id
  organizationId String
  customerId     String
  customer       Customer @relation(fields: [customerId], references: [id])
}`,
  `model Operator {
  id             String        @id
  organizationId String
  name           String
  someId         String?
  everyId        String?
  noneId         String?
  isId           String?
  isNotId        String?
  some           Organization? @relation("some", fields: [someId], references: [id])
  every          Organization? @relation("every", fields: [everyId], references: [id])
  none           Organization? @relation("none", fields: [noneId], references: [id])
  is             Organization? @relation("is", fields: [isId], references: [id])
  isNot          Organization? @relation("isNot", fields: [isNotId], references: [id])
  uses           OperatorUse[]
}`,
  `model OperatorUse {
  id             String   @id
  organizationId String
  operatorId     String
  operator       Operator @relation(fields: [operatorId], references: [id])
}`,
  `model User {
  id      String   @id
  name    String
  boxes   Box[]    @relation("main")
  box     Box?     @relation("single")
  profile Profile? @relation("main")
}`,
  `model Box {
  id             String  @id
  organizationId String
  singleId       String? @unique
  listedId       String?
  single         User?   @relation("single", fields: [singleId], references: [id])
  listed         User?   @relation("main", fields: [listedId], references: [id])
}`,
  `model Profile {
  id             String  @id
  organizationId String
  userId         String? @unique
  user           User?   @relation("main", fields: [userId], references: [id])
}`,
];

export const KEYS_SCHEMA_TEXT = MODEL_TEXTS.join("\n\n");

export function keysSchemaTextWithout(model: string): string {
  return MODEL_TEXTS.filter(
    (text) => !text.startsWith(`model ${model} {`),
  ).join("\n\n");
}
