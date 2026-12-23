import type { CallRecord, CallRow } from "../call-record";

export const ORG_A = "0190a000-0000-4000-8000-00000000000a";
export const ORG_B = "0190a000-0000-4000-8000-00000000000b";
export const CORRELATION_ID = "0190a000-0000-7000-8000-000000000001";

export function recordOf(overrides: Partial<CallRecord> = {}): CallRecord {
  return {
    organizationId: ORG_A,
    credentialType: "api_key",
    credentialId: "0190a000-0000-7000-8000-0000000000c1",
    userId: null,
    operation: "organization.read",
    method: "GET",
    status: 200,
    outcome: "ok",
    reason: null,
    durationMs: 12,
    correlationId: CORRELATION_ID,
    refusal: false,
    ...overrides,
  };
}

export function rowOf(number: number, overrides: Partial<CallRow> = {}) {
  const row: CallRow = {
    id: `0190a000-0000-7000-8000-${String(number).padStart(12, "0")}`,
    organizationId: ORG_A,
    credentialType: "api_key",
    credentialId: "0190a000-0000-7000-8000-0000000000c1",
    userId: null,
    operation: "organization.read",
    method: "GET",
    status: 200,
    outcome: "ok",
    reason: null,
    durationMs: 12,
    count: 1,
    correlationId: CORRELATION_ID,
    createdAt: new Date("2027-02-15T12:00:00.000Z"),
    ...overrides,
  };
  return row;
}

export function rowsOf(
  first: number,
  last: number,
  overrides: Partial<CallRow> = {},
): CallRow[] {
  return Array.from({ length: last - first + 1 }, (_, index) =>
    rowOf(first + index, overrides),
  );
}

export function pendingWork(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

// WHY: the production build shares this state between copies of a module, so a test that loads
// a fresh copy has to forget it too.
export function forgetSharedState(): void {
  for (const key of Object.getOwnPropertySymbols(globalThis)) {
    if (Symbol.keyFor(key)?.startsWith("gatojs.")) {
      Reflect.deleteProperty(globalThis, key);
    }
  }
}
