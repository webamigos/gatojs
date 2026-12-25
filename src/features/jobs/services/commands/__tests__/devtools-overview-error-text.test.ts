// @vitest-environment node
import { createTranslator } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../i18n/en.json";
import pl from "../../../i18n/pl.json";

const { state, logger, readOutboxCounters } = vi.hoisted(() => {
  process.env.REDIS_URL = "redis://localhost:6379";
  process.env.JOBS_PREFIX = "devtools_overview_text_unit";
  return {
    state: { locale: "en" as "en" | "pl" },
    logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
    readOutboxCounters: vi.fn(),
  };
});

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/logger", () => ({ logger }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("next-intl/server", () => ({
  getLocale: async () => state.locale,
  getTranslations: async (namespace: string) =>
    createTranslator({
      locale: state.locale,
      messages: { jobs: state.locale === "pl" ? pl : en },
      namespace: namespace as "jobs",
    }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: {
      getSession: async () => ({
        user: { id: "user-1", role: "admin" },
        session: { activeOrganizationId: "org-1" },
      }),
    },
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    member: {
      findFirst: async () => ({
        role: "owner",
        organization: { timezone: null },
      }),
    },
    organization: {
      findUnique: async () => ({ timezone: null }),
      findMany: async () => [],
    },
  },
}));
vi.mock("ioredis", () => ({
  Redis: function Redis() {
    return {
      on: vi.fn(),
      disconnect: vi.fn(),
      scan: async () => ["0", []],
      mget: async () => [],
    };
  },
}));
vi.mock("../../../runtime/admin-queue", () => ({
  queueCounts: async () => ({}),
  listFailedJobs: async () => [],
  retryFailedJob: vi.fn(),
}));
vi.mock("../../../outbox/stats", () => ({ readOutboxCounters }));
vi.mock("@/shared/lib/jobs/enqueue-job", () => ({ enqueueJob: vi.fn() }));
vi.mock(
  "@/server-registry.generated",
  async () => (await import("./registry-fixture")).fixtureRegistry,
);

import { devtoolsJobsOverview } from "../devtools-overview";

beforeEach(() => {
  logger.error.mockClear();
  readOutboxCounters.mockReset();
  readOutboxCounters.mockRejectedValue(new Error("connection lost"));
});

describe("devtoolsJobsOverview when a query fails", () => {
  it.each([
    ["en", "Could not read the job queues"],
    ["pl", "Nie udało się odczytać kolejek zadań"],
  ] as const)(
    "returns the text of the request's language (%s) and reports no missing message",
    async (locale, text) => {
      state.locale = locale;

      const result = await devtoolsJobsOverview();

      expect(result).toEqual({
        success: false,
        code: "jobs.devtools-overview-failed",
        error: text,
      });
      expect(logger.error.mock.calls.map(([message]) => message)).toEqual([
        "jobs.devtools-overview-failed",
      ]);
    },
  );
});
