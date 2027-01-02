import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { readFollowUpListFilters } from "../follow-up-list.schemas";

const PERSON = "0190a000-0000-7000-8000-0000000000e1";
const REASON = "0190a000-0000-7000-8000-0000000000a1";

const DEFAULTS = {
  page: 1,
  pageSize: 50,
  assignee: "mine",
  reason: undefined,
  state: undefined,
};

describe("the filters of the list of follow-ups", () => {
  it.each([undefined, null, {}, "assignee=everyone", 7, []])(
    "are the defaults for %j",
    (input) => {
      expect(readFollowUpListFilters(input)).toEqual(DEFAULTS);
    },
  );

  it("read every value of the address", () => {
    expect(
      readFollowUpListFilters({
        page: "3",
        pageSize: "25",
        assignee: PERSON,
        reason: REASON,
        state: "overdue",
      }),
    ).toEqual({
      page: 3,
      pageSize: 25,
      assignee: PERSON,
      reason: REASON,
      state: "overdue",
    });
  });

  it.each(["mine", "everyone", "nobody", PERSON])(
    "read the assignee %s",
    (assignee) => {
      expect(readFollowUpListFilters({ assignee })).toEqual({
        ...DEFAULTS,
        assignee,
      });
    },
  );

  it.each(["none", REASON])("read the reason %s", (reason) => {
    expect(readFollowUpListFilters({ reason })).toEqual({
      ...DEFAULTS,
      reason,
    });
  });

  it.each(["overdue", "today", "later"])("read the state %s", (state) => {
    expect(readFollowUpListFilters({ state })).toEqual({ ...DEFAULTS, state });
  });

  it.each([
    { assignee: "" },
    { assignee: "somebody" },
    { assignee: "none" },
    { assignee: "EVERYONE" },
    { assignee: null },
    { assignee: ["everyone"] },
    { assignee: ["everyone", "nobody"] },
    { assignee: [PERSON, PERSON] },
    { assignee: { not: null } },
    { reason: "" },
    { reason: "No answer" },
    { reason: "nobody" },
    { reason: null },
    { reason: ["none"] },
    { reason: [REASON, REASON] },
    { reason: { not: null } },
    { state: "" },
    { state: "closed" },
    { state: "Today" },
    { state: null },
    { state: ["today"] },
    { state: ["today", "later"] },
    { page: "0" },
    { page: "-1" },
    { page: "1.5" },
    { page: ["2"] },
    { pageSize: "7" },
  ])("leave out the wrong value %j", (input) => {
    expect(readFollowUpListFilters(input)).toEqual(DEFAULTS);
  });

  it("keep the right values next to a wrong one", () => {
    expect(
      readFollowUpListFilters({
        assignee: "nobody",
        reason: "sometimes",
        state: "later",
      }),
    ).toEqual({ ...DEFAULTS, assignee: "nobody", state: "later" });
  });

  const anyText = fc.oneof(
    fc.anything(),
    fc.constantFrom("mine", "everyone", "nobody", "none", "today", PERSON),
  );

  test.prop([
    fc.oneof(
      fc.anything(),
      fc.record({ assignee: anyText, reason: anyText, state: anyText }),
    ),
  ])("never fail and never let through another value", (input) => {
    const { assignee, reason, state } = readFollowUpListFilters(input);

    expect(assignee).toMatch(/^(mine|everyone|nobody|[0-9a-f-]{36})$/i);
    expect(reason ?? "none").toMatch(/^(none|[0-9a-f-]{36})$/i);
    expect([undefined, "overdue", "today", "later"]).toContain(state);
  });
});
