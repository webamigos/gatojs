import { randomBytes } from "node:crypto";

export interface FormAddress {
  organizationId: string;
  key: string;
}

const KEY_BYTES = 16;
const ORGANIZATION_LENGTH = 22;
const ADDRESS = /^[A-Za-z0-9_-]{44}$/;

function encodeOrganization(organizationId: string): string {
  return Buffer.from(organizationId.replaceAll("-", ""), "hex").toString(
    "base64url",
  );
}

function decodeOrganization(encoded: string): string {
  return Buffer.from(encoded, "base64url")
    .toString("hex")
    .replace(/(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

export function createFormKey(): string {
  return randomBytes(KEY_BYTES).toString("base64url");
}

export function formAddress({ organizationId, key }: FormAddress): string {
  return `${encodeOrganization(organizationId)}${key}`;
}

export function readFormAddress(value: unknown): FormAddress | null {
  if (typeof value !== "string" || !ADDRESS.test(value)) {
    return null;
  }
  const encoded = value.slice(0, ORGANIZATION_LENGTH);
  const organizationId = decodeOrganization(encoded);
  return encodeOrganization(organizationId) === encoded
    ? { organizationId, key: value.slice(ORGANIZATION_LENGTH) }
    : null;
}
