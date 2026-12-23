import type { ScopeDataModel } from "../tenant-scope";
import { SCOPE_DATA_MODEL } from "./scope-data-model.fixture";

export const REQUEST_DATA_MODEL: ScopeDataModel = {
  ...SCOPE_DATA_MODEL,
  Customer: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "invoices", kind: "object", type: "Invoice", isList: true },
      {
        name: "organization",
        kind: "object",
        type: "Organization",
        isList: false,
      },
    ],
  },
  Invoice: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "number", kind: "scalar", type: "String" },
      { name: "customerId", kind: "scalar", type: "String" },
      { name: "customer", kind: "object", type: "Customer", isList: false },
      { name: "lines", kind: "object", type: "InvoiceLine", isList: true },
      {
        name: "organization",
        kind: "object",
        type: "Organization",
        isList: false,
      },
    ],
  },
  InvoiceLine: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "invoiceId", kind: "scalar", type: "String" },
      { name: "invoice", kind: "object", type: "Invoice", isList: false },
    ],
  },
};

export const UNREAD_DATA_MODEL: ScopeDataModel = {
  ...SCOPE_DATA_MODEL,
  Customer: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "invoices", kind: "object", type: "Invoice" },
    ],
  },
  Invoice: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "customer", kind: "object", type: "Customer" },
      { name: "lines", kind: "object", type: "InvoiceLine" },
    ],
  },
  InvoiceLine: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "invoice", kind: "object", type: "Invoice" },
    ],
  },
};

export const REQUEST_SCHEMA_TEXT = `model Customer {
  id             String    @id
  organizationId String
  name           String
  invoices       Invoice[]
}

model Invoice {
  id             String        @id
  organizationId String
  customerId     String?
  customer       Customer?     @relation(fields: [customerId], references: [id])
  lines          InvoiceLine[]
}

model InvoiceLine {
  id        String  @id
  invoiceId String
  invoice   Invoice @relation(fields: [invoiceId], references: [id])
}
`;
