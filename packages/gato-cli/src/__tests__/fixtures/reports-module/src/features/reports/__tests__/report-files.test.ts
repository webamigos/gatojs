// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { StorageScopeError } from "@/features/storage/api";
import { useInMemoryStorage } from "@/features/storage/testing";
import { readReport, writeReport } from "../services/report-files";

const O1_REPORT = "orgs/o1/reports/2026/12/r.csv";
const O2_REPORT = "orgs/o2/reports/2026/12/r.csv";
const bytes = (text: string) => new TextEncoder().encode(text);

let memory: ReturnType<typeof useInMemoryStorage>;

beforeEach(() => {
  memory = useInMemoryStorage();
});

afterEach(() => {
  memory.reset();
});

describe("reports files on storage", () => {
  it("writes reports/2026/12/r.csv for o1 and reads it back as text/csv", async () => {
    await writeReport(
      { organizationId: "o1" },
      O1_REPORT,
      bytes("month,total\n12,40\n"),
    );

    expect(await readReport({ organizationId: "o1" }, O1_REPORT)).toEqual({
      body: bytes("month,total\n12,40\n"),
      contentType: "text/csv",
    });
    expect(memory.storage.keys()).toEqual([O1_REPORT]);
  });

  it("returns null for a report that was never written", async () => {
    expect(await readReport({ organizationId: "o1" }, O1_REPORT)).toBeNull();
  });

  it("throws StorageScopeError when o1 writes a key of o2 and stores nothing", async () => {
    await expect(
      writeReport({ organizationId: "o1" }, O2_REPORT, bytes("x")),
    ).rejects.toBeInstanceOf(StorageScopeError);
    expect(memory.storage.keys()).toEqual([]);
  });

  it("throws StorageScopeError when o1 reads a key of o2", async () => {
    memory.storage.seed(O2_REPORT, new Date("2026-12-01T00:00:00.000Z"));

    await expect(
      readReport({ organizationId: "o1" }, O2_REPORT),
    ).rejects.toBeInstanceOf(StorageScopeError);
  });

  it("lets o2 read its own report while o1 cannot", async () => {
    await writeReport({ organizationId: "o2" }, O2_REPORT, bytes("o2"));

    expect(await readReport({ organizationId: "o2" }, O2_REPORT)).toEqual({
      body: bytes("o2"),
      contentType: "text/csv",
    });
    await expect(
      readReport({ organizationId: "o1" }, O2_REPORT),
    ).rejects.toBeInstanceOf(StorageScopeError);
  });
});
