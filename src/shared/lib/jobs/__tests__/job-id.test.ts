// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { jobKeyHash } from "../job-id";

describe("jobKeyHash", () => {
  it("x.y, org-a, k1 daje przypięty literał sha256", () => {
    expect(jobKeyHash("x.y", "org-a", "k1")).toBe(
      "x.y-3c034910dfb599480ffcc42d0642ea3b6745934e",
    );
  });

  it("ten sam klucz w org-b daje inny przypięty literał", () => {
    expect(jobKeyHash("x.y", "org-b", "k1")).toBe(
      "x.y-12a50e110cc623327e46e6c4d69f9bfb13ce0e6f",
    );
  });

  it("inny klucz w tej samej organizacji daje inny literał", () => {
    expect(jobKeyHash("x.y", "org-a", "k2")).toBe(
      "x.y-478f764b065c36f30b1dbe8ad2ee242a9bebb284",
    );
  });

  it("organizacja null daje literał różny od tekstu null", () => {
    expect(jobKeyHash("x.y", null, "1")).toBe(
      "x.y-5fde28ce44ed430ebab723d9fa8d79b0f480bbcf",
    );
    expect(jobKeyHash("x.y", "null", "1")).toBe(
      "x.y-f798f026bab359436d14b35aa92b70bd78f81521",
    );
  });

  it("klucz z polskimi znakami jest haszowany jako UTF-8", () => {
    expect(jobKeyHash("x.y", "org-a", "zażółć")).toBe(
      "x.y-f97c563f1e02600fe284676cb2b9db23b3b105fd",
    );
  });

  it("nazwa joba wchodzi do haszu i do prefiksu", () => {
    expect(jobKeyHash("invoices.render-pdf", "org-a", "k1")).toBe(
      "invoices.render-pdf-9e66dc466cf1387de5f44d395be6d6739cbfad26",
    );
  });

  it("wynik dla klucza 1 nie składa się z samych cyfr, nie ma dwukropka i ma długość prefiksu plus 40", () => {
    const id = jobKeyHash("x.y", null, "1");

    expect(id).not.toMatch(/^\d+$/);
    expect(id).not.toContain(":");
    expect(id).toHaveLength("x.y-".length + 40);
  });

  test.prop([
    fc.constantFrom("x.y", "invoices.render-pdf", "audit-logs.prune"),
    fc.option(fc.string(), { nil: null }),
    fc.string(),
  ])(
    "dowolny klucz daje <job>- i 40 małych znaków hex, bez dwukropka",
    (job, organizationId, key) => {
      const id = jobKeyHash(job, organizationId, key);

      expect(id.startsWith(`${job}-`)).toBe(true);
      expect(id.slice(job.length + 1)).toMatch(/^[0-9a-f]{40}$/);
      expect(id).not.toContain(":");
    },
  );

  test.prop([fc.string(), fc.string(), fc.string()])(
    "jest deterministyczny",
    (organizationId, key, job) => {
      expect(jobKeyHash(job, organizationId, key)).toBe(
        jobKeyHash(job, organizationId, key),
      );
    },
  );

  test.prop([fc.string(), fc.string(), fc.string()])(
    "różne organizacje dla tego samego klucza dają różne id",
    (a, b, key) => {
      fc.pre(a !== b);

      expect(jobKeyHash("x.y", a, key)).not.toBe(jobKeyHash("x.y", b, key));
    },
  );

  test.prop([fc.string(), fc.string()])(
    "organizacja null i dowolna organizacja tekstowa dają różne id",
    (organizationId, key) => {
      expect(jobKeyHash("x.y", null, key)).not.toBe(
        jobKeyHash("x.y", organizationId, key),
      );
    },
  );
});
