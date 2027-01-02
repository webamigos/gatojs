import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryView } from "../../contracts/entry.types";
import { entryValues } from "../entry-form-values";

const COMPANY_ID = "0190a000-0000-7000-8000-000000000001";
const ANNA_ID = "0190a000-0000-7000-8000-0000000000e1";

const ENTRY: EntryView = {
  id: "0190a000-0000-7000-8000-0000000000f1",
  version: "2027-03-01T09:00:00.000Z",
  kind: "call",
  text: "Asked\nfor a quote",
  occurredAt: "2027-02-28T23:30:15.250Z",
  authorName: "Marek",
  canChange: true,
  company: { id: COMPANY_ID, name: "Northwind" },
  person: { id: ANNA_ID, name: "Anna" },
};

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T23:30:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the values of the form of an entry", () => {
  it("are a note of now about this company or person for a new entry", () => {
    expect(
      entryValues(undefined, { companyId: COMPANY_ID }, "Europe/Warsaw"),
    ).toEqual({
      kind: "note",
      text: "",
      day: "2027-03-02",
      time: "00:30",
      companyId: COMPANY_ID,
      personId: null,
    });
    expect(
      entryValues(undefined, { personId: ANNA_ID }, "America/New_York"),
    ).toEqual({
      kind: "note",
      text: "",
      day: "2027-03-01",
      time: "18:30",
      companyId: null,
      personId: ANNA_ID,
    });
  });

  it("are the saved ones for a saved entry, on both pages", () => {
    for (const about of [{ companyId: COMPANY_ID }, { personId: ANNA_ID }]) {
      expect(entryValues(ENTRY, about, "Europe/Warsaw")).toEqual({
        kind: "call",
        text: "Asked\nfor a quote",
        day: "2027-03-01",
        time: "00:30",
        companyId: COMPANY_ID,
        personId: ANNA_ID,
      });
    }
  });

  it("have no person when the entry has none", () => {
    expect(
      entryValues({ ...ENTRY, person: null }, { companyId: COMPANY_ID }, "UTC"),
    ).toMatchObject({ companyId: COMPANY_ID, personId: null });
  });
});
