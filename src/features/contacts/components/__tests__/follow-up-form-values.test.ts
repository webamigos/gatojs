import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FollowUpView } from "../../contracts/follow-up.types";
import {
  followUpValues,
  readDone,
  readFollowUp,
  type FollowUpFormValues,
} from "../follow-up-form-values";

const MARTA_ID = "0190a000-0000-7000-8000-0000000000b1";
const JAN_ID = "0190a000-0000-7000-8000-0000000000b2";
const REASON_ID = "0190a000-0000-7000-8000-0000000000a1";

const SAVED: FollowUpView = {
  id: "0190a000-0000-7000-8000-0000000001f1",
  version: "2027-02-20T09:00:00.111Z",
  dueOn: "2027-02-26",
  state: "overdue",
  note: "Ask about the budget",
  reason: { id: REASON_ID, name: "Quote sent" },
  assignee: { id: JAN_ID, name: "Jan Kowalski" },
  company: null,
  person: null,
};

const TYPED: FollowUpFormValues = {
  dueOn: "2027-03-10",
  reasonId: null,
  note: "",
  assigneeId: null,
};

const FIRST_ALLOWED_MS = Date.UTC(2027, 2, 2);
const DAY_MS = 86_400_000;
const dayFrom = (days: number) =>
  new Date(FIRST_ALLOWED_MS + days * DAY_MS).toISOString().slice(0, 10);

const wrongIn = (
  dueOn: string,
  saved?: FollowUpView,
  timezone = "Europe/Warsaw",
) => [...readFollowUp({ ...TYPED, dueOn }, saved, timezone).wrong];

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-03-01T23:30:00.000Z"),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the values of the form of a follow-up", () => {
  it("are empty and for the person who adds it when it is new", () => {
    expect(followUpValues(undefined, MARTA_ID)).toEqual({
      dueOn: "",
      reasonId: null,
      note: "",
      assigneeId: MARTA_ID,
    });
  });

  it("are the saved ones, and not for the person who looks", () => {
    expect(followUpValues(SAVED, MARTA_ID)).toEqual({
      dueOn: "2027-02-26",
      reasonId: REASON_ID,
      note: "Ask about the budget",
      assigneeId: JAN_ID,
    });
  });

  it("stay empty when a saved one has no reason, note or person", () => {
    expect(
      followUpValues(
        { ...SAVED, reason: null, note: null, assignee: null },
        MARTA_ID,
      ),
    ).toEqual({
      dueOn: "2027-02-26",
      reasonId: null,
      note: "",
      assigneeId: null,
    });
  });
});

describe("the allowed days of a follow-up", () => {
  it.each([
    ["Europe/Warsaw", "2027-03-01", ["dueOn"]],
    ["Europe/Warsaw", "2027-03-02", []],
    ["Europe/Warsaw", "2032-03-02", []],
    ["Europe/Warsaw", "2032-03-03", ["dueOn"]],
    ["America/New_York", "2027-02-28", ["dueOn"]],
    ["America/New_York", "2027-03-01", []],
    ["America/New_York", "2032-03-01", []],
    ["America/New_York", "2032-03-02", ["dueOn"]],
  ])("in %s on %s give the problems %j", (timezone, dueOn, problems) => {
    expect(wrongIn(dueOn, undefined, timezone)).toEqual(problems);
  });

  it.each(["", "soon", "2030-02-31", "2030-13-01", "3/10/2027"])(
    "do not have '%s'",
    (dueOn) => {
      expect(wrongIn(dueOn)).toEqual(["dueOn"]);
    },
  );

  it("have the saved past day only when it is left alone", () => {
    expect(wrongIn("2027-02-26", SAVED)).toEqual([]);
    expect(wrongIn("2027-02-25", SAVED)).toEqual(["dueOn"]);
    expect(wrongIn("2027-02-27", SAVED)).toEqual(["dueOn"]);
    expect(wrongIn("2027-02-26", undefined)).toEqual(["dueOn"]);
  });

  test.prop([fc.integer({ min: -4000, max: -1 })])(
    "have no past day unless it is the saved one",
    (days) => {
      const dueOn = dayFrom(days);
      expect(wrongIn(dueOn, { ...SAVED, dueOn })).toEqual([]);
      expect(wrongIn(dueOn)).toEqual(["dueOn"]);
    },
  );

  test.prop([fc.integer({ min: 0, max: 1827 })])(
    "have every day of the next five years",
    (days) => {
      expect(wrongIn(dayFrom(days))).toEqual([]);
    },
  );
});

describe("the other fields of a follow-up", () => {
  it("are read as typed", () => {
    const values = {
      dueOn: "2027-03-10",
      reasonId: REASON_ID,
      note: "Ask about\nthe budget",
      assigneeId: JAN_ID,
    };

    expect(readFollowUp(values, undefined, "UTC").input).toEqual(values);
  });

  it.each([
    [500, []],
    [501, ["note"]],
  ])(
    "with a note of %i characters have the problems %j",
    (length, problems) => {
      const { wrong } = readFollowUp(
        { ...TYPED, note: "x".repeat(length) },
        undefined,
        "UTC",
      );

      expect([...wrong]).toEqual(problems);
    },
  );

  it("have both problems at once, also with a saved one", () => {
    const { wrong } = readFollowUp(
      { ...TYPED, dueOn: "2027-02-25", note: "x".repeat(501) },
      SAVED,
      "UTC",
    );

    expect(new Set(wrong)).toEqual(new Set(["dueOn", "note"]));
  });
});

describe("the next follow-up of a done one", () => {
  it("is not there when its note has only spaces and there is no day", () => {
    const { input, wrong } = readDone(
      { kind: "call", text: "", nextOn: "", nextNote: "   " },
      "Europe/Warsaw",
    );

    expect([...wrong]).toEqual([]);
    expect(input).toStrictEqual({ outcome: "done" });
  });
});
