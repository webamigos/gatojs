// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findExtensionPointProblems } from "../../../scripts/lib/architecture/extension-points";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

type Row = { key: string; module: string };
type JobCatalog = { jobs?: Row[]; schedules?: Row[] };

const row = (key: string, module: string): Row => ({ key, module });

const JOBS_FILE = `export const jobs = { "x.send": { handler: async () => null } };
export const schedules = { "x.send-daily": { job: "x.send", cron: "0 3 * * *" } };
`;

describe("jobs and schedules extension points", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  const writeCatalog = ({ jobs = [], schedules = [] }: JobCatalog) => {
    const expand = (rows: Row[]) =>
      rows.map((entry) => ({
        ...entry,
        stability: "stable",
        description: "x",
      }));
    write(
      "src/extension-points.generated.ts",
      `export const extensionPoints = ${JSON.stringify(
        { jobs: expand(jobs), schedules: expand(schedules) },
        null,
        2,
      )};\n`,
    );
  };

  const FULL_CATALOG: JobCatalog = {
    jobs: [row("x.send", "x")],
    schedules: [row("x.send-daily", "x")],
  };

  const problems = () => findExtensionPointProblems(root);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "extension-points-jobs-"));
    write("src/features/x/jobs.ts", JOBS_FILE);
    writeCatalog(FULL_CATALOG);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  describe("agreement", () => {
    it("reports nothing when jobs.ts and the catalog list the same jobs and schedules", async () => {
      await expect(problems()).resolves.toEqual([]);
    });

    it("reports nothing for a feature without jobs.ts and without rows", async () => {
      fs.rmSync(path.join(root, "src/features/x/jobs.ts"));
      writeCatalog({});
      await expect(problems()).resolves.toEqual([]);
    });

    it("reports nothing when jobs.ts exports no schedules and the catalog has no schedule rows", async () => {
      write(
        "src/features/x/jobs.ts",
        'export const jobs = { "x.send": { handler: async () => null } };\n',
      );
      writeCatalog({ jobs: [row("x.send", "x")] });
      await expect(problems()).resolves.toEqual([]);
    });
  });

  describe("code without a catalog row", () => {
    it("reports a job missing from the catalog with the file of jobs.ts", async () => {
      writeCatalog({ schedules: [row("x.send-daily", "x")] });
      await expect(problems()).resolves.toEqual([
        "x.send: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      ]);
    });

    it("reports a schedule missing from the catalog with the file of jobs.ts", async () => {
      writeCatalog({ jobs: [row("x.send", "x")] });
      await expect(problems()).resolves.toEqual([
        "x.send-daily: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      ]);
    });

    it("reports both when the catalog has neither, jobs first", async () => {
      writeCatalog({});
      await expect(problems()).resolves.toEqual([
        "x.send: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
        "x.send-daily: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      ]);
    });

    it("reports a job filed only under schedules and a schedule filed only under jobs", async () => {
      writeCatalog({
        jobs: [row("x.send-daily", "x")],
        schedules: [row("x.send", "x")],
      });
      const result = await problems();
      expect(result).toHaveLength(4);
      expect(result).toContain(
        "x.send: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      );
      expect(result).toContain(
        "x.send-daily: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      );
    });

    it("reports a job missing from the catalog when the same key is only a catalogued schedule", async () => {
      writeCatalog({
        jobs: [],
        schedules: [row("x.send", "x"), row("x.send-daily", "x")],
      });
      const result = await problems();
      expect(result).toContain(
        "x.send: missing from EXTENSION_POINTS.md (src/features/x/jobs.ts)",
      );
    });
  });

  describe("catalog row without code", () => {
    it("reports a catalogued job that jobs.ts does not define", async () => {
      writeCatalog({
        jobs: [row("x.send", "x"), row("x.ghost", "x")],
        schedules: FULL_CATALOG.schedules,
      });
      const result = await problems();
      expect(result).toHaveLength(1);
      expect(result[0]).toMatch(/^x\.ghost: no job/);
      expect(result[0]).toContain("src/features/x/jobs.ts");
    });

    it("reports a catalogued schedule that jobs.ts does not define", async () => {
      writeCatalog({
        jobs: FULL_CATALOG.jobs,
        schedules: [row("x.send-daily", "x"), row("x.ghost-daily", "x")],
      });
      const result = await problems();
      expect(result).toHaveLength(1);
      expect(result[0]).toMatch(/^x\.ghost-daily: no schedule/);
      expect(result[0]).toContain("src/features/x/jobs.ts");
    });

    it("reports a job row for a feature without jobs.ts", async () => {
      fs.rmSync(path.join(root, "src/features/x/jobs.ts"));
      writeCatalog({ jobs: [row("x.send", "x")] });
      const result = await problems();
      expect(result).toHaveLength(1);
      expect(result[0]).toMatch(/^x\.send: no job/);
    });

    it("reports a schedule row for a feature without jobs.ts", async () => {
      fs.rmSync(path.join(root, "src/features/x/jobs.ts"));
      writeCatalog({ schedules: [row("x.send-daily", "x")] });
      const result = await problems();
      expect(result).toHaveLength(1);
      expect(result[0]).toMatch(/^x\.send-daily: no schedule/);
    });

    it("reports a schedule row when jobs.ts exports no schedules", async () => {
      write(
        "src/features/x/jobs.ts",
        'export const jobs = { "x.send": { handler: async () => null } };\n',
      );
      const result = await problems();
      expect(result).toHaveLength(1);
      expect(result[0]).toMatch(/^x\.send-daily: no schedule/);
    });
  });

  describe("namespacing", () => {
    it("reports a job key that does not start with its module", async () => {
      write(
        "src/features/x/jobs.ts",
        'export const jobs = { "other.send": { handler: async () => null } };\n',
      );
      writeCatalog({ jobs: [row("other.send", "x")] });
      await expect(problems()).resolves.toContain(
        'other.send: must start with "x."',
      );
    });

    it("reports a schedule key that does not start with its module", async () => {
      write(
        "src/features/x/jobs.ts",
        'export const schedules = { "other.daily": { job: "x.send", cron: "0 3 * * *" } };\n',
      );
      writeCatalog({ schedules: [row("other.daily", "x")] });
      await expect(problems()).resolves.toContain(
        'other.daily: must start with "x."',
      );
    });

    it("reports a job key that is only the module prefix", async () => {
      write(
        "src/features/x/jobs.ts",
        'export const jobs = { "x.": { handler: async () => null } };\n',
      );
      writeCatalog({ jobs: [row("x.", "x")] });
      await expect(problems()).resolves.toContain('x.: must start with "x."');
    });
  });
});

describe("jobs and schedules of the repo", () => {
  const EXPECTED: Record<string, { jobs: string[]; schedules: string[] }> = {
    jobs: {
      jobs: [
        "jobs.organization-schedules-tick",
        "jobs.outbox-prune",
        "jobs.purge-organization",
        "jobs.send-mail",
        "jobs.send-system-mail",
      ],
      schedules: [
        "jobs.organization-schedules-tick-minutely",
        "jobs.outbox-prune-daily",
      ],
    },
    "audit-logs": {
      jobs: [
        "audit-logs.prune",
        "audit-logs.prune-accounts",
        "audit-logs.prune-dispatch",
      ],
      schedules: ["audit-logs.prune-daily"],
    },
    uploads: {
      jobs: ["uploads.orphans", "uploads.orphans-dispatch"],
      schedules: ["uploads.orphans-daily"],
    },
  };

  const installed = Object.keys(EXPECTED).filter((module) =>
    fs.existsSync(path.join(repoRoot, "src/features", module, "jobs.ts")),
  );

  it("the catalog and the code agree", async () => {
    await expect(findExtensionPointProblems(repoRoot)).resolves.toEqual([]);
  }, 30_000);

  it.each(installed)(
    "the catalog lists the jobs and schedules of %s",
    async (module) => {
      const { extensionPoints } =
        (await import("../../extension-points.generated")) as unknown as {
          extensionPoints: Record<string, { key: string; module: string }[]>;
        };
      const keysOf = (kind: string) =>
        (extensionPoints[kind] ?? [])
          .filter((entry) => entry.module === module)
          .map((entry) => entry.key)
          .sort();
      expect(keysOf("jobs")).toEqual(EXPECTED[module].jobs);
      expect(keysOf("schedules")).toEqual(EXPECTED[module].schedules);
    },
  );
});
