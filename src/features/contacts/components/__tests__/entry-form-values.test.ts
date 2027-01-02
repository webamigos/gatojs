import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EntryView } from "../../contracts/entry.types";
import { entryValues, readEntry } from "../entry-form-values";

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
      comeBackOn: "",
      reasonId: null,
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
      comeBackOn: "",
      reasonId: null,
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
        comeBackOn: "",
        reasonId: null,
      });
    }
  });

  it("have no person when the entry has none", () => {
    expect(
      entryValues({ ...ENTRY, person: null }, { companyId: COMPANY_ID }, "UTC"),
    ).toMatchObject({ companyId: COMPANY_ID, personId: null });
  });

  it("have no company when the entry has none, and are sent without one", () => {
    const values = entryValues(
      { ...ENTRY, company: null },
      { personId: ANNA_ID },
      "Europe/Warsaw",
    );
    const { input, wrong } = readEntry(
      { ...values, text: "Asked for two quotes" },
      { day: "2027-03-01", time: "00:30" },
      "Europe/Warsaw",
    );

    expect([...wrong]).toEqual([]);
    expect(input).toStrictEqual({
      kind: "call",
      text: "Asked for two quotes",
      companyId: null,
      personId: ANNA_ID,
    });
  });
});

describe("the follow-up of a new entry", () => {
  const TYPED = {
    kind: "call",
    text: "Called",
    day: "2027-03-02",
    time: "00:30",
    companyId: COMPANY_ID,
    personId: null,
    comeBackOn: "",
    reasonId: null,
  } as const;
  const NOW = { day: "2027-03-02", time: "00:30" };
  const REASON_ID = "0190a000-0000-7000-8000-0000000000a1";

  it("is read with its day and reason, and without a note", () => {
    const { input, wrong } = readEntry(
      { ...TYPED, comeBackOn: "2027-03-10", reasonId: REASON_ID },
      NOW,
      "Europe/Warsaw",
    );

    expect([...wrong]).toEqual([]);
    expect(input).toStrictEqual({
      kind: "call",
      text: "Called",
      companyId: COMPANY_ID,
      personId: null,
      followUp: { dueOn: "2027-03-10", reasonId: REASON_ID, note: null },
    });
  });

  it("is not there without a day, also when a reason is left", () => {
    const { input, wrong } = readEntry(
      { ...TYPED, reasonId: REASON_ID },
      NOW,
      "Europe/Warsaw",
    );

    expect([...wrong]).toEqual([]);
    expect(input).not.toHaveProperty("followUp");
    expect(input).not.toHaveProperty("reasonId");
    expect(input).not.toHaveProperty("comeBackOn");
  });

  it.each([
    ["Europe/Warsaw", "2027-03-01", ["followUp"]],
    ["Europe/Warsaw", "2027-03-02", []],
    ["Europe/Warsaw", "2032-03-02", []],
    ["Europe/Warsaw", "2032-03-03", ["followUp"]],
    ["America/New_York", "2027-03-01", []],
    ["America/New_York", "2032-03-02", ["followUp"]],
    ["Europe/Warsaw", "2030-02-31", ["followUp"]],
    ["Europe/Warsaw", "soon", ["followUp"]],
  ])("in %s on %s gives the problems %j", (timezone, comeBackOn, problems) => {
    const { wrong } = readEntry({ ...TYPED, comeBackOn }, NOW, timezone);

    expect([...wrong]).toEqual(problems);
  });
});
