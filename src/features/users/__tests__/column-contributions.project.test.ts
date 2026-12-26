import { describe, expect, it } from "vitest";
import { clientModuleSlots } from "@/modules.client.generated";
import { isColumnContribution } from "@/shared/lib/modules/column-slots";
import type { RegisteredContribution } from "@/shared/lib/modules/slots";

function columnProblems(registry: readonly RegisteredContribution[]): string[] {
  return registry
    .filter((contribution) => contribution.slot === "users.table.columns")
    .filter((contribution) => !isColumnContribution(contribution))
    .map(
      (contribution) =>
        `${contribution.id} contributes to users.table.columns without a header`,
    );
}

function contribution(
  id: string,
  header: unknown,
  slot = "users.table.columns",
): RegisteredContribution {
  return {
    slot,
    id,
    priority: 10,
    roles: undefined,
    component: () => Promise.resolve({ default: () => null }),
    module: "x",
    kind: "client",
    header,
  } as unknown as RegisteredContribution;
}

describe("users.table.columns contributions", () => {
  it("names a contribution without a header", () => {
    expect(columnProblems([contribution("x.bad", undefined)])).toEqual([
      "x.bad contributes to users.table.columns without a header",
    ]);
  });

  it("names a contribution with an empty header", () => {
    expect(columnProblems([contribution("x.empty", "")])).toEqual([
      "x.empty contributes to users.table.columns without a header",
    ]);
  });

  it("accepts a contribution with a header and ignores other slots", () => {
    expect(
      columnProblems([
        contribution("x.good", "col-good"),
        contribution("x.other", undefined, "users.table.row-actions"),
      ]),
    ).toEqual([]);
  });

  it("every installed contribution to users.table.columns is a column", () => {
    expect(columnProblems(clientModuleSlots)).toEqual([]);
  });
});
