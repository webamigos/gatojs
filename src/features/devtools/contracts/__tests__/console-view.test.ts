import { describe, expect, it } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import { LIVE_VIEW, PUPIL_NARROW_MS, entriesForView } from "../console-view";

const entry = (
  seq: number,
  page: string | null,
  kind = "command",
): DevtoolsEntry => ({
  seq,
  at: "2026-12-11T10:00:00.000Z",
  session: "s1",
  requestId: null,
  page,
  kind,
  module: null,
  durationMs: null,
  data: {},
});

describe("console view", () => {
  it("starts live and unfiltered", () => {
    expect(LIVE_VIEW).toEqual({ frozen: null, thisPageOnly: false });
  });

  it("narrows the pupil for 300 ms", () => {
    expect(PUPIL_NARROW_MS).toBe(300);
  });

  it("shows the live entries of every page in the live view", () => {
    const live = [entry(1, "/pl/users"), entry(2, "/en/accounts")];

    expect(entriesForView(live, LIVE_VIEW, { pathname: "/pl/users" })).toEqual(
      live,
    );
  });

  it("shows the frozen entries instead of the live ones", () => {
    const live = [entry(1, null), entry(2, null)];
    const frozen = [entry(1, null)];

    expect(
      entriesForView(
        live,
        { frozen, thisPageOnly: false },
        { pathname: "/users" },
      ),
    ).toEqual(frozen);
  });

  it("keeps only the current page, ignoring the locale prefix", () => {
    const live = [
      entry(1, "/pl/users"),
      entry(2, "/en/accounts"),
      entry(3, "/users"),
    ];

    expect(
      entriesForView(
        live,
        { frozen: null, thisPageOnly: true },
        { pathname: "/pl/users" },
      ),
    ).toEqual([live[0], live[2]]);
  });

  it("filters by kind", () => {
    const live = [entry(1, null, "command"), entry(2, null, "event")];

    expect(
      entriesForView(live, LIVE_VIEW, { kind: "event", pathname: "/" }),
    ).toEqual([live[1]]);
  });
});
