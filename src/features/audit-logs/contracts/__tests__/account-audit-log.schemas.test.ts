import { fc, test } from "@fast-check/vitest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { accountAuditLogFiltersSchema } from "../account-audit-log.schemas";

const DEFAULTS = { page: 1, pageSize: 25, tab: "organization" };
const SUBJECT_ID = "01a27925-0900-7000-8000-000000000000";

beforeAll(() => {
  vi.stubEnv("TZ", "Europe/Warsaw");
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe("accountAuditLogFiltersSchema", () => {
  it.each([[{}], [undefined], [null], ["text"], [[]]])(
    "gives the defaults for the input %j",
    (input) => {
      expect(accountAuditLogFiltersSchema.parse(input)).toEqual(DEFAULTS);
    },
  );

  it("reads every filter from URL strings", () => {
    expect(
      accountAuditLogFiltersSchema.parse({
        tab: "accounts",
        page: "3",
        pageSize: "50",
        action: "user.role_changed",
        subjectUserId: SUBJECT_ID,
        from: "2026-10-29",
        to: "2026-10-30",
      }),
    ).toEqual({
      tab: "accounts",
      page: 3,
      pageSize: 50,
      action: "user.role_changed",
      subjectUserId: SUBJECT_ID,
      from: new Date("2026-10-28T23:00:00.000Z"),
      to: new Date("2026-10-30T22:59:59.999Z"),
    });
  });

  it.each([["members"], ["ACCOUNTS"], [""], [["accounts"]], [1], [null]])(
    "falls back to the organization tab for %j",
    (tab) => {
      expect(accountAuditLogFiltersSchema.parse({ tab })).toEqual(DEFAULTS);
    },
  );

  it.each([
    ["not-a-uuid"],
    [""],
    [`${SUBJECT_ID}0`],
    [` ${SUBJECT_ID} `],
    [[SUBJECT_ID]],
    [7],
  ])("refuses the subject id %j and leaves the list unfiltered", (id) => {
    expect(
      accountAuditLogFiltersSchema.parse({
        tab: "accounts",
        subjectUserId: id,
      }),
    ).toEqual({ page: 1, pageSize: 25, tab: "accounts" });
  });

  it("lower-cases an upper-case subject id", () => {
    expect(
      accountAuditLogFiltersSchema.parse({
        subjectUserId: "01A27925-0900-7000-8000-00000000ABCD",
      }),
    ).toEqual({
      ...DEFAULTS,
      subjectUserId: "01a27925-0900-7000-8000-00000000abcd",
    });
  });

  it("keeps the valid filters next to a refused subject id", () => {
    expect(
      accountAuditLogFiltersSchema.parse({
        subjectUserId: "not-a-uuid",
        action: "user.role_changed",
        tab: "accounts",
      }),
    ).toEqual({
      page: 1,
      pageSize: 25,
      tab: "accounts",
      action: "user.role_changed",
    });
  });

  it("trims the action", () => {
    expect(
      accountAuditLogFiltersSchema.parse({ action: "  user.removed " }),
    ).toEqual({ ...DEFAULTS, action: "user.removed" });
  });

  it.each([["   "], [["user.removed"]], ["a".repeat(201)]])(
    "drops the unusable action %j",
    (action) => {
      expect(accountAuditLogFiltersSchema.parse({ action })).toEqual(DEFAULTS);
    },
  );

  it.each([["abc"], ["2026-02-30"], ["2026-10-29T10:00:00Z"], [20261029]])(
    "drops the malformed date %j",
    (date) => {
      expect(
        accountAuditLogFiltersSchema.parse({ from: date, to: date }),
      ).toEqual(DEFAULTS);
    },
  );

  it.each([
    ["10", 10],
    ["100", 100],
    ["101", 25],
    ["0", 25],
    ["-10", 25],
    ["10.5", 25],
    ["abc", 25],
  ])("reads the page size %j as %i", (pageSize, expected) => {
    expect(accountAuditLogFiltersSchema.parse({ pageSize }).pageSize).toBe(
      expected,
    );
  });

  test.prop([
    fc.oneof(
      fc.integer({ max: 0 }),
      fc.constantFrom("0", "-1", "1.5", "abc", "", "NaN", "Infinity"),
    ),
  ])("an invalid page gives page 1", (page) => {
    expect(accountAuditLogFiltersSchema.parse({ page }).page).toBe(1);
  });

  test.prop([fc.uuid()])("any UUID is kept as the subject id", (id) => {
    expect(
      accountAuditLogFiltersSchema.parse({ subjectUserId: id }).subjectUserId,
    ).toBe(id);
  });

  test.prop([fc.anything()])("no input throws", (input) => {
    expect(() => accountAuditLogFiltersSchema.parse(input)).not.toThrow();
  });
});
