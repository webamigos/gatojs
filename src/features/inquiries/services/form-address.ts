import { randomBytes } from "node:crypto";

export interface FormAddress {
  organizationId: string;
  key: string;
}

const KEY_BYTES = 16;
const ORGANIZATION_LENGTH = 22;
const ADDRESS = /^[A-Za-z0-9_-]{44}$/;

export function createFormKey(): string {
  throw new Error("not implemented");
}

export function formAddress({ organizationId, key }: FormAddress): string {
  throw new Error("not implemented");
}

export function readFormAddress(value: unknown): FormAddress | null {
  throw new Error("not implemented");
}
