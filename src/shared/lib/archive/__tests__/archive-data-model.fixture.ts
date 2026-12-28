import type { ScopeDataModel } from "@/shared/lib/tenant-scope/tenant-scope";

export const ARCHIVE_DATA_MODEL: ScopeDataModel = {
  Region: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "customers", kind: "object", type: "Customer", isList: true },
    ],
  },
  Customer: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      {
        name: "archivedAt",
        kind: "scalar",
        type: "DateTime",
        isOptional: true,
      },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
      {
        name: "region",
        kind: "object",
        type: "Region",
        isList: false,
        isOptional: true,
      },
      { name: "contacts", kind: "object", type: "Contact", isList: true },
      { name: "deals", kind: "object", type: "Deal", isList: true },
    ],
  },
  Contact: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      {
        name: "archivedAt",
        kind: "scalar",
        type: "DateTime",
        isOptional: true,
      },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
      { name: "customer", kind: "object", type: "Customer", isList: false },
      { name: "notes", kind: "object", type: "Note", isList: true },
    ],
  },
  Note: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "text", kind: "scalar", type: "String" },
      {
        name: "archivedAt",
        kind: "scalar",
        type: "DateTime",
        isOptional: true,
      },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
      { name: "contact", kind: "object", type: "Contact", isList: false },
    ],
  },
  Deal: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "customer", kind: "object", type: "Customer", isList: false },
    ],
  },
  Folder: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      {
        name: "archivedAt",
        kind: "scalar",
        type: "DateTime",
        isOptional: true,
      },
      {
        name: "archivedById",
        kind: "scalar",
        type: "String",
        isOptional: true,
      },
      {
        name: "parent",
        kind: "object",
        type: "Folder",
        relationName: "tree",
        isList: false,
        isOptional: true,
      },
      {
        name: "children",
        kind: "object",
        type: "Folder",
        relationName: "tree",
        isList: true,
      },
    ],
  },
};

export const ARCHIVE_SCHEMA_TEXT = `model Customer {
  id             String    @id
  organizationId String
  name           String
  archivedAt     DateTime?
  archivedById   String?
  contacts       Contact[]
  deals          Deal[]
}

model Contact {
  id             String    @id
  organizationId String
  name           String
  archivedAt     DateTime?
  archivedById   String?
  customerId     String
  customer       Customer  @relation(fields: [customerId], references: [id])
}

model Deal {
  id             String   @id
  organizationId String
  name           String
  customerId     String
  customer       Customer @relation(fields: [customerId], references: [id])
}
`;

export const ARCHIVE_RUNTIME_MODELS = {
  Customer: {
    dbName: null,
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "archivedAt", kind: "scalar", type: "DateTime" },
      { name: "archivedById", kind: "scalar", type: "String" },
      {
        name: "contacts",
        kind: "object",
        type: "Contact",
        relationName: "ContactToCustomer",
      },
      {
        name: "deals",
        kind: "object",
        type: "Deal",
        relationName: "CustomerToDeal",
      },
    ],
  },
  Contact: {
    dbName: null,
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "archivedAt", kind: "scalar", type: "DateTime" },
      { name: "archivedById", kind: "scalar", type: "String" },
      { name: "customerId", kind: "scalar", type: "String" },
      {
        name: "customer",
        kind: "object",
        type: "Customer",
        relationName: "ContactToCustomer",
      },
    ],
  },
  Deal: {
    dbName: null,
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "customerId", kind: "scalar", type: "String" },
      {
        name: "customer",
        kind: "object",
        type: "Customer",
        relationName: "CustomerToDeal",
      },
    ],
  },
};
