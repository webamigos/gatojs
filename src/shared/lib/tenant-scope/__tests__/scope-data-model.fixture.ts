import { withRelationCardinality } from "../relation-cardinality";
import type { ScopeDataModel } from "../tenant-scope";

const CLIENT_DATA_MODEL: ScopeDataModel = {
  Organization: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "slug", kind: "scalar", type: "String" },
      { name: "logo", kind: "scalar", type: "String" },
      { name: "metadata", kind: "scalar", type: "String" },
      { name: "createdAt", kind: "scalar", type: "DateTime" },
      { name: "members", kind: "object", type: "Member" },
      { name: "invitations", kind: "object", type: "Invitation" },
      { name: "apiKeys", kind: "object", type: "ApiKey" },
      { name: "auditLogs", kind: "object", type: "AuditLog" },
    ],
  },
  Member: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "userId", kind: "scalar", type: "String" },
      { name: "role", kind: "scalar", type: "String" },
      { name: "createdAt", kind: "scalar", type: "DateTime" },
      { name: "organization", kind: "object", type: "Organization" },
      { name: "user", kind: "object", type: "User" },
    ],
  },
  Invitation: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "email", kind: "scalar", type: "String" },
      { name: "role", kind: "scalar", type: "String" },
      { name: "status", kind: "scalar", type: "String" },
      { name: "inviterId", kind: "scalar", type: "String" },
      { name: "organization", kind: "object", type: "Organization" },
      { name: "inviter", kind: "object", type: "User" },
    ],
  },
  AuditLog: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "userId", kind: "scalar", type: "String" },
      { name: "action", kind: "scalar", type: "String" },
      { name: "entityType", kind: "scalar", type: "String" },
      { name: "entityId", kind: "scalar", type: "String" },
      { name: "oldData", kind: "scalar", type: "Json" },
      { name: "newData", kind: "scalar", type: "Json" },
      { name: "channel", kind: "enum", type: "AuditChannel" },
      { name: "createdAt", kind: "scalar", type: "DateTime" },
      { name: "organization", kind: "object", type: "Organization" },
      { name: "user", kind: "object", type: "User" },
    ],
  },
  ApiKey: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "organizationId", kind: "scalar", type: "String" },
      { name: "createdById", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "hashedKey", kind: "scalar", type: "String" },
      { name: "organization", kind: "object", type: "Organization" },
      { name: "createdBy", kind: "object", type: "User" },
    ],
  },
  User: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "name", kind: "scalar", type: "String" },
      { name: "email", kind: "scalar", type: "String" },
      { name: "role", kind: "scalar", type: "String" },
      { name: "sessions", kind: "object", type: "Session" },
      { name: "accounts", kind: "object", type: "Account" },
      { name: "members", kind: "object", type: "Member" },
      { name: "invitations", kind: "object", type: "Invitation" },
      { name: "createdApiKeys", kind: "object", type: "ApiKey" },
      { name: "auditLogs", kind: "object", type: "AuditLog" },
    ],
  },
  Session: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "token", kind: "scalar", type: "String" },
      { name: "userId", kind: "scalar", type: "String" },
      { name: "userAgent", kind: "scalar", type: "String" },
      { name: "activeOrganizationId", kind: "scalar", type: "String" },
      { name: "expiresAt", kind: "scalar", type: "DateTime" },
      { name: "user", kind: "object", type: "User" },
    ],
  },
  Account: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "accountId", kind: "scalar", type: "String" },
      { name: "providerId", kind: "scalar", type: "String" },
      { name: "userId", kind: "scalar", type: "String" },
      { name: "password", kind: "scalar", type: "String" },
      { name: "user", kind: "object", type: "User" },
    ],
  },
  Verification: {
    fields: [
      { name: "id", kind: "scalar", type: "String" },
      { name: "identifier", kind: "scalar", type: "String" },
      { name: "value", kind: "scalar", type: "String" },
      { name: "expiresAt", kind: "scalar", type: "DateTime" },
    ],
  },
};

const SCHEMA_TEXT = `model Organization {
  id          String       @id
  members     Member[]
  invitations Invitation[]
  apiKeys     ApiKey[]
  auditLogs   AuditLog[]
}

model Member {
  organizationId String
  userId         String
  organization   Organization @relation(fields: [organizationId], references: [id])
  user           User         @relation(fields: [userId], references: [id])
}

model Invitation {
  organizationId String
  inviterId      String
  organization   Organization @relation(fields: [organizationId], references: [id])
  inviter        User         @relation(fields: [inviterId], references: [id])
}

model AuditLog {
  organizationId String
  userId         String?
  organization   Organization @relation(fields: [organizationId], references: [id])
  user           User?        @relation(fields: [userId], references: [id])
}

model ApiKey {
  organizationId String
  createdById    String
  organization   Organization @relation(fields: [organizationId], references: [id])
  createdBy      User         @relation(fields: [createdById], references: [id])
}
`;

export const SCOPE_DATA_MODEL = withRelationCardinality(
  CLIENT_DATA_MODEL,
  SCHEMA_TEXT,
);
