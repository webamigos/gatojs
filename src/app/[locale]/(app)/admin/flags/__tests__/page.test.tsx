import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireModuleAccess, getFlagsOverviewQuery, setRequestLocale, steps } =
  vi.hoisted(() => ({
    requireModuleAccess: vi.fn(),
    getFlagsOverviewQuery: vi.fn(),
    setRequestLocale: vi.fn(),
    steps: [] as string[],
  }));

vi.mock("next-intl/server", () => ({
  setRequestLocale,
  getTranslations: async () => (key: string) => `feature-flags.${key}`,
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess,
}));
vi.mock(
  "@/features/feature-flags/services/queries/flags-overview-query",
  () => ({
    getFlagsOverviewQuery,
  }),
);
vi.mock("@/features/feature-flags/components/flags-table", () => ({
  FlagsTable: ({ overview }: { overview: unknown }) => (
    <section aria-label="flags">{JSON.stringify(overview)}</section>
  ),
}));

import FlagsPage from "../page";

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const page = (locale = "en") =>
  FlagsPage({ params: Promise.resolve({ locale }) });

beforeEach(() => {
  steps.length = 0;
  requireModuleAccess.mockReset().mockImplementation(async () => {
    steps.push("access");
    return { userId: "admin-1", organizationId: "org-1" };
  });
  getFlagsOverviewQuery.mockReset().mockImplementation(async () => {
    steps.push("query");
    return {
      flags: [],
      leftovers: [{ key: "projects.old", organizations: 4 }],
    };
  });
});

describe("/admin/flags", () => {
  it("checks access to the module before it reads the flags", async () => {
    render(await page());

    expect(requireModuleAccess).toHaveBeenCalledWith("feature-flags");
    expect(steps).toEqual(["access", "query"]);
  });

  it("reads nothing when access is refused", async () => {
    requireModuleAccess.mockRejectedValue(
      Object.assign(new Error("refused"), NOT_FOUND),
    );

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(getFlagsOverviewQuery).not.toHaveBeenCalled();
  });

  it("reads the flags in the language of the page", async () => {
    render(await page("pl"));

    expect(setRequestLocale).toHaveBeenCalledWith("pl");
    expect(getFlagsOverviewQuery.mock.calls).toEqual([["pl"]]);
  });

  it("has a title, a description and the flags that it read", async () => {
    render(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "feature-flags.title" }),
    ).toBeVisible();
    expect(screen.getByText("feature-flags.description")).toBeVisible();
    expect(screen.getByRole("region", { name: "flags" })).toHaveTextContent(
      '{"flags":[],"leftovers":[{"key":"projects.old","organizations":4}]}',
    );
  });
});
