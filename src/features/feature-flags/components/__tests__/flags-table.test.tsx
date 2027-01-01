import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./flags-ui-fixture")).routing,
);
vi.mock(
  "next/navigation",
  async () => (await import("./flags-ui-fixture")).navigation,
);
vi.mock("sonner", async () => (await import("./flags-ui-fixture")).sonner);
vi.mock("../../services/commands/remove-flag-values-command", () => ({
  removeFlagValuesCommand: vi.fn(),
}));

import type {
  FlagOverview,
  FlagsOverview,
} from "../../services/queries/flags-overview-query";
import { FlagsTable } from "../flags-table";
import { inFlagsApp } from "./flags-ui-fixture";

const AI_SUMMARY: FlagOverview = {
  key: "projects.ai-summary",
  label: "AI summary",
  state: "default",
  default: false,
  organizations: 7,
  removeBy: "2027-06-30",
  isPastRemoval: false,
};

const PDF_EXPORT: FlagOverview = {
  key: "projects.pdf-export",
  label: "PDF export",
  state: "default",
  default: true,
  organizations: 0,
  removeBy: null,
  isPastRemoval: false,
};

const EMPTY = "There are no flags in the code yet";
const LEFTOVERS = "Saved values without a flag";

function show(overview: Partial<FlagsOverview>, locale: "en" | "pl" = "en") {
  return render(
    inFlagsApp(
      <FlagsTable overview={{ flags: [], leftovers: [], ...overview }} />,
      { locale },
    ),
  );
}

const rowOf = (label: string) =>
  screen.getByRole("row", { name: new RegExp(label) });

describe("the table of flags", () => {
  it("has a name and a column for each fact", () => {
    show({ flags: [AI_SUMMARY] });

    const table = screen.getByRole("table", { name: "Feature flags" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent),
    ).toEqual(["Flag", "State", "Own values", "Remove by"]);
  });

  it("links the name of a flag to its page", () => {
    show({ flags: [AI_SUMMARY, PDF_EXPORT] });

    expect(screen.getByRole("link", { name: "AI summary" })).toHaveAttribute(
      "href",
      "/admin/flags/projects.ai-summary",
    );
    expect(screen.getByRole("link", { name: "PDF export" })).toHaveAttribute(
      "href",
      "/admin/flags/projects.pdf-export",
    );
  });

  it("shows the number of own values", () => {
    show({ flags: [AI_SUMMARY] });

    expect(
      within(rowOf("AI summary")).getByRole("cell", { name: "7" }),
    ).toBeVisible();
  });

  it.each([
    ["default", false, "Default: off"],
    ["default", true, "Default: on"],
    ["on", false, "On for everybody"],
    ["off-for-everybody", true, "Off for everybody"],
  ] as const)(
    "says the state %s of a flag with the default %s in words",
    (state, byDefault, text) => {
      show({ flags: [{ ...AI_SUMMARY, state, default: byDefault }] });

      expect(within(rowOf("AI summary")).getByText(text)).toBeVisible();
    },
  );

  it("shows the day of removal without a warning before it has passed", () => {
    show({ flags: [AI_SUMMARY] });

    expect(within(rowOf("AI summary")).getByText("Jun 30, 2027")).toBeVisible();
    expect(screen.queryByText(/Due for removal/)).toBeNull();
  });

  it("says since when a flag is due for removal", () => {
    show({ flags: [{ ...AI_SUMMARY, isPastRemoval: true }, PDF_EXPORT] });

    expect(
      within(rowOf("AI summary")).getByText(
        "Due for removal since Jun 30, 2027",
      ),
    ).toBeVisible();
    expect(
      within(rowOf("PDF export")).queryByText(/Due for removal/),
    ).toBeNull();
  });

  it("speaks Polish on a Polish page", () => {
    show({ flags: [{ ...AI_SUMMARY, isPastRemoval: true }] }, "pl");

    expect(screen.getByRole("table", { name: "Flagi funkcji" })).toBeVisible();
    expect(screen.getByText("Domyślnie wyłączona")).toBeVisible();
    expect(screen.getByText("Do usunięcia od 30 cze 2027")).toBeVisible();
  });
});

describe("an app without flags", () => {
  it("says how to add the first one", () => {
    show({});

    expect(screen.getByText(EMPTY)).toBeVisible();
    expect(
      screen.getByText(
        "Add the first one with defineFlag in src/features/<feature>/flags.ts",
      ),
    ).toBeVisible();
    expect(screen.queryByText(LEFTOVERS)).toBeNull();
  });

  it("still shows the saved values of removed flags", () => {
    show({ leftovers: [{ key: "projects.old-export", organizations: 1 }] });

    expect(screen.getByText(EMPTY)).toBeVisible();
    expect(screen.getByText("projects.old-export")).toBeVisible();
  });

  it("is not the message of an app with a flag", () => {
    show({ flags: [AI_SUMMARY] });

    expect(screen.queryByText(EMPTY)).toBeNull();
  });
});

describe("saved values without a flag", () => {
  it("are a table with the key, the number of organizations and a button to remove them", () => {
    show({
      flags: [AI_SUMMARY],
      leftovers: [{ key: "projects.old-export", organizations: 3 }],
    });

    const table = screen.getByRole("table", { name: LEFTOVERS });
    const row = within(table).getByRole("row", {
      name: /projects\.old-export/,
    });
    expect(within(row).getByRole("cell", { name: "3" })).toBeVisible();
    expect(
      within(row).getByRole("button", { name: "Remove saved values" }),
    ).toBeEnabled();
    expect(
      screen.getByText(
        "These flags are no longer in the code. Their values do nothing.",
      ),
    ).toBeVisible();
  });

  it("are the only ones with a button to remove them", () => {
    show({ flags: [AI_SUMMARY, PDF_EXPORT] });

    expect(
      screen.queryByRole("button", { name: /Remove saved values/ }),
    ).toBeNull();
    expect(screen.queryByText(LEFTOVERS)).toBeNull();
  });
});
