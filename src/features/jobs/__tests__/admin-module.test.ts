// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import jobsModule from "../module";

const i18nDirectory = path.resolve(import.meta.dirname, "../i18n");

function messages(locale: "pl" | "en"): Record<string, unknown> {
  return JSON.parse(
    readFileSync(path.join(i18nDirectory, `${locale}.json`), "utf8"),
  ) as Record<string, unknown>;
}

describe("jobs module admin surface", () => {
  it("is visible to global admins only", () => {
    expect(jobsModule.adminOnly).toBe(true);
  });

  it("owns the /admin/jobs route", () => {
    expect(jobsModule.routePrefixes).toEqual(["/admin/jobs"]);
  });

  it("declares the two audited commands", () => {
    expect(jobsModule.commands).toEqual(["jobs.retry", "jobs.run-now"]);
  });

  it("declares the job.retried and job.triggered audit actions", () => {
    expect(jobsModule.auditActions?.map(({ action }) => action)).toEqual([
      "job.retried",
      "job.triggered",
    ]);
  });

  it("has one nav item pointing at /admin/jobs", () => {
    expect(jobsModule.nav).toHaveLength(1);
    expect(jobsModule.nav[0]).toMatchObject({
      id: "jobs.admin",
      href: "/admin/jobs",
      labelKey: "nav",
    });
  });

  it.each(["pl", "en"] as const)(
    "has every nav and audit label key in the %s messages",
    (locale) => {
      const dictionary = messages(locale);
      const keys = [
        ...jobsModule.nav.map(({ labelKey }) => labelKey),
        ...(jobsModule.auditActions ?? []).map(({ labelKey }) => labelKey),
      ];

      expect(keys).toHaveLength(3);
      for (const key of keys) {
        expect(typeof dictionary[key]).toBe("string");
        expect(dictionary[key]).not.toBe("");
      }
    },
  );
});
