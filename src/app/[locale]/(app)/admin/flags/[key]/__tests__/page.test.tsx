import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import english from "@/features/feature-flags/i18n/en.json";
import polish from "@/features/feature-flags/i18n/pl.json";

const { requireModuleAccess, getFlagDetailsQuery, setRequestLocale, steps } =
  vi.hoisted(() => ({
    requireModuleAccess: vi.fn(),
    getFlagDetailsQuery: vi.fn(),
    setRequestLocale: vi.fn(),
    steps: [] as string[],
  }));

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    setRequestLocale,
    getTranslations: async () =>
      createTranslator({
        locale: "en",
        messages: {
          "feature-flags":
            setRequestLocale.mock.lastCall?.[0] === "pl" ? polish : english,
        },
        namespace: "feature-flags",
      }),
  };
});
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess,
}));
vi.mock("@/features/feature-flags/services/queries/flag-details-query", () => ({
  getFlagDetailsQuery,
}));
vi.mock("@/features/feature-flags/components/flag-state-form", () => ({
  FlagStateForm: ({
    flag,
  }: {
    flag: { key: string; state: string; note: string; default: boolean };
  }) => (
    <section aria-label="state">
      {[flag.key, flag.state, flag.note, String(flag.default)].join(" | ")}
    </section>
  ),
}));
vi.mock("@/features/feature-flags/components/flag-organizations", () => ({
  FlagOrganizations: ({
    flagKey,
    isOffForEverybody,
    list,
    search,
  }: {
    flagKey: string;
    isOffForEverybody: boolean;
    list: { totalItems: number };
    search: string | undefined;
  }) => (
    <section aria-label="organizations">
      {[flagKey, String(isOffForEverybody), list.totalItems, search].join(
        " | ",
      )}
    </section>
  ),
}));

import FlagPage from "../page";

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const DETAILS = {
  key: "projects.pdf-export",
  label: "PDF export",
  state: "off-for-everybody",
  default: true,
  organizations: 1,
  removeBy: null,
  isPastRemoval: false,
  note: "the service is down",
  permanent: "Emergency stop of the PDF service",
  updatedAt: new Date("2027-01-10T08:00:00.000Z"),
  updatedBy: "Anna",
  list: {
    items: [],
    totalItems: 37,
    totalPages: 2,
    currentPage: 1,
    pageSize: 20,
  },
};

const page = ({
  locale = "en",
  searchParams = {},
}: {
  locale?: string;
  searchParams?: Record<string, string | string[] | undefined>;
} = {}) =>
  FlagPage({
    params: Promise.resolve({ locale, key: "projects.pdf-export" }),
    searchParams: Promise.resolve(searchParams),
  });

beforeEach(() => {
  steps.length = 0;
  requireModuleAccess.mockReset().mockImplementation(async () => {
    steps.push("access");
    return {
      userId: "admin-1",
      organizationId: "org-1",
      timezone: "America/New_York",
    };
  });
  getFlagDetailsQuery.mockReset().mockImplementation(async () => {
    steps.push("query");
    return DETAILS;
  });
});

describe("/admin/flags/<key>", () => {
  it("checks access to the module before it reads the flag", async () => {
    render(await page());

    expect(requireModuleAccess).toHaveBeenCalledWith("feature-flags");
    expect(steps).toEqual(["access", "query"]);
  });

  it("reads nothing when access is refused", async () => {
    requireModuleAccess.mockRejectedValue(
      Object.assign(new Error("refused"), NOT_FOUND),
    );

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
    expect(getFlagDetailsQuery).not.toHaveBeenCalled();
  });

  it("does not exist for a flag that is not in the code", async () => {
    getFlagDetailsQuery.mockResolvedValue(null);

    await expect(page()).rejects.toMatchObject(NOT_FOUND);
  });

  it("reads the flag of the address with its search, its page and its language", async () => {
    render(
      await page({
        locale: "pl",
        searchParams: { search: "alf", page: "2" },
      }),
    );

    expect(setRequestLocale).toHaveBeenCalledWith("pl");
    expect(getFlagDetailsQuery).toHaveBeenCalledTimes(1);
    expect(getFlagDetailsQuery).toHaveBeenCalledWith(
      "projects.pdf-export",
      expect.objectContaining({ search: "alf", page: "2" }),
      "pl",
    );
  });

  it("has the label as its title and the reason why the flag stays", async () => {
    render(await page());

    expect(
      screen.getByRole("heading", { level: 1, name: "PDF export" }),
    ).toBeVisible();
    expect(
      screen.getByText("Stays in the app: Emergency stop of the PDF service"),
    ).toBeVisible();
  });

  it.each([
    ["en", "Anna", "Last change: 1/10/27, 3:00 AM, Anna"],
    ["en", null, "Last change: 1/10/27, 3:00 AM"],
    ["pl", "Anna", "Ostatnia zmiana: 10.01.2027, 03:00, Anna"],
  ])(
    "in %s with the author %s says when it was changed, in the time zone of the organization",
    async (locale, updatedBy, text) => {
      getFlagDetailsQuery.mockResolvedValue({ ...DETAILS, updatedBy });

      render(await page({ locale }));

      expect(screen.getByText(text)).toBeVisible();
    },
  );

  it("says nothing about a change when nothing is saved", async () => {
    getFlagDetailsQuery.mockResolvedValue({
      ...DETAILS,
      updatedAt: null,
      updatedBy: null,
    });

    render(await page());

    expect(screen.queryByText(/Last change/)).toBeNull();
  });

  it("gives the form the saved state and the reason", async () => {
    render(await page());

    expect(screen.getByRole("region", { name: "state" })).toHaveTextContent(
      "projects.pdf-export | off-for-everybody | the service is down | true",
    );
  });

  it("gives the list its organizations, the search and that the flag is off for everybody", async () => {
    render(await page({ searchParams: { search: "alf" } }));

    expect(
      screen.getByRole("region", { name: "organizations" }),
    ).toHaveTextContent("projects.pdf-export | true | 37 | alf");
  });

  it("does not tell the list that a flag that is on is off for everybody", async () => {
    getFlagDetailsQuery.mockResolvedValue({ ...DETAILS, state: "on" });
    render(await page({ searchParams: { search: "alf" } }));

    expect(
      screen.getByRole("region", { name: "organizations" }),
    ).toHaveTextContent("projects.pdf-export | false | 37 | alf");
  });
});
