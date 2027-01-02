import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    modules: {
      contacts: { permissions: { "contacts.edit": ["owner", "admin"] } },
    },
    organizationRoles: {
      seller: {
        base: "member",
        label: { en: "Seller", pl: "Handlowiec" },
        permissions: ["contacts.edit"],
      },
    },
  },
}));

import type { OrgContext } from "@/shared/lib/auth/org-context";
import {
  canChangeEntry,
  changedEntryFields,
  momentOfEntry,
} from "../entry-rules";

const ME = "0190a000-0000-7000-8000-0000000000c1";
const SOMEBODY = "0190a000-0000-7000-8000-0000000000c2";
const USUAL = new Date("2027-02-01T08:15:30.123Z");

function viewer(
  orgRole: "owner" | "admin" | "member",
  memberRole: string = orgRole,
): OrgContext {
  return {
    userId: ME,
    organizationId: "0190a000-0000-7000-8000-00000000000a",
    orgRole,
    memberRole,
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
  };
}

describe("who may change an entry", () => {
  it.each([
    ["an owner", viewer("owner"), true, true, true],
    ["an admin", viewer("admin"), true, true, true],
    ["a member who may edit", viewer("member", "seller"), true, false, false],
    ["a member who may only see", viewer("member"), false, false, false],
  ])("is %s: own, of somebody, of nobody", (_name, context, ...answers) => {
    expect([
      canChangeEntry(context, { authorId: ME }),
      canChangeEntry(context, { authorId: SOMEBODY }),
      canChangeEntry(context, { authorId: null }),
    ]).toEqual(answers);
  });
});

describe("the moment of an entry", () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2027-03-01T10:00:00.000Z"),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the usual one when nobody typed it", () => {
    expect(momentOfEntry(undefined, USUAL)).toEqual(
      new Date("2027-02-01T08:15:30.123Z"),
    );
  });

  it.each([
    ["1999-12-31T23:59:59.999Z", "1999-12-31T23:59:59.999Z"],
    ["2027-03-02T10:00:00.000Z", "2027-03-02T10:00:00.000Z"],
    ["2027-03-02T11:00:00+01:00", "2027-03-02T10:00:00.000Z"],
  ])("typed as %s is %s", (typed, moment) => {
    expect(momentOfEntry(typed, USUAL)).toEqual(new Date(moment));
  });

  it.each(["2027-03-02T10:00:00.001Z", "2027-03-03T00:00:00.000Z"])(
    "is refused when it is more than a day ahead: %s",
    (typed) => {
      expect(() => momentOfEntry(typed, USUAL)).toThrow(
        expect.objectContaining({ code: "core.invalid-input" }),
      );
    },
  );
});

describe("the changed fields of an entry", () => {
  const SAVED = {
    kind: "note",
    text: "Asked for a quote",
    occurredAt: new Date("2027-02-20T14:30:15.250Z"),
    companyId: "company-1",
    personId: null,
  };

  it("are none for equal values, also for another object of the same moment", () => {
    expect(
      changedEntryFields(SAVED, {
        ...SAVED,
        occurredAt: new Date("2027-02-20T14:30:15.250Z"),
      }),
    ).toEqual([]);
  });

  it.each([
    [{ kind: "call" }, ["kind"]],
    [{ text: "asked for a quote" }, ["text"]],
    [{ occurredAt: new Date("2027-02-20T14:30:15.251Z") }, ["occurredAt"]],
    [{ companyId: "company-2" }, ["companyId"]],
    [{ companyId: null, personId: "person-1" }, ["companyId", "personId"]],
  ])("are only names, case %#", (typed, names) => {
    expect(changedEntryFields(SAVED, { ...SAVED, ...typed })).toEqual(names);
  });
});
