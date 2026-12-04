import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireModuleAccess,
  mockGetJobsOverviewQuery,
  mockSetRequestLocale,
  timeline,
} = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  mockGetJobsOverviewQuery: vi.fn(),
  mockSetRequestLocale: vi.fn(),
  timeline: [] as string[],
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: (locale: string) => mockSetRequestLocale(locale),
  getTranslations: vi.fn(
    async (scope?: string | { namespace?: string }) => (key: string) => {
      const namespace = typeof scope === "string" ? scope : scope?.namespace;
      return `${namespace ?? ""}.${key}`;
    },
  ),
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: (key: string) => mockRequireModuleAccess(key),
}));
vi.mock("@/features/jobs/services/queries/jobs-overview-query", () => ({
  getJobsOverviewQuery: () => mockGetJobsOverviewQuery(),
}));
vi.mock("@/features/jobs/components/jobs-admin-view", () => ({
  JobsAdminView: ({ overview }: { overview: { redis: string } }) => (
    <section aria-label="jobs admin view">{overview.redis}</section>
  ),
}));

import JobsAdminPage from "../page";

const OVERVIEW = { redis: "unreachable-marker" };

class NotFound extends Error {
  digest = "NEXT_HTTP_ERROR_FALLBACK;404";
}

beforeEach(() => {
  timeline.length = 0;
  mockSetRequestLocale.mockReset();
  mockRequireModuleAccess.mockReset();
  mockRequireModuleAccess.mockImplementation(async () => {
    timeline.push("guard");
    return { userId: "admin-1", organizationId: "org-1" };
  });
  mockGetJobsOverviewQuery.mockReset();
  mockGetJobsOverviewQuery.mockImplementation(async () => {
    timeline.push("query");
    return OVERVIEW;
  });
});

async function renderPage() {
  return render(
    await JobsAdminPage({ params: Promise.resolve({ locale: "en" }) }),
  );
}

describe("/admin/jobs page", () => {
  it("is protected by access to the jobs module", async () => {
    await renderPage();

    expect(mockRequireModuleAccess).toHaveBeenCalledTimes(1);
    expect(mockRequireModuleAccess).toHaveBeenCalledWith("jobs");
  });

  it("checks access before it loads the overview", async () => {
    await renderPage();

    expect(timeline).toEqual(["guard", "query"]);
  });

  it("sets the request locale", async () => {
    await renderPage();

    expect(mockSetRequestLocale).toHaveBeenCalledWith("en");
  });

  it("renders the view with the overview it loaded", async () => {
    await renderPage();

    expect(screen.getByLabelText("jobs admin view")).toHaveTextContent(
      "unreachable-marker",
    );
  });

  it("never loads the overview or renders the view when access is refused", async () => {
    mockRequireModuleAccess.mockRejectedValue(new NotFound());

    await expect(
      JobsAdminPage({ params: Promise.resolve({ locale: "en" }) }),
    ).rejects.toBeInstanceOf(NotFound);

    expect(mockGetJobsOverviewQuery).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("jobs admin view")).toBeNull();
  });
});
