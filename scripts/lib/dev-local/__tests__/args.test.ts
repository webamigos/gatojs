import { describe, expect, it } from "vitest";
import { confirmReset, parseArgs } from "../args";
import { schemaCommand } from "../schema";
import { urlLines } from "../urls";

describe("parseArgs", () => {
  it("defaults to up", () => {
    expect(parseArgs([])).toEqual({ mode: "up" });
  });

  it("parses --down", () => {
    expect(parseArgs(["--down"])).toEqual({ mode: "down" });
  });

  it("parses --reset without confirmation skip", () => {
    expect(parseArgs(["--reset"])).toEqual({ mode: "reset", yes: false });
  });

  it("parses --reset --yes", () => {
    expect(parseArgs(["--reset", "--yes"])).toEqual({
      mode: "reset",
      yes: true,
    });
    expect(parseArgs(["--yes", "--reset"])).toEqual({
      mode: "reset",
      yes: true,
    });
  });

  it("rejects an unknown option", () => {
    expect(() => parseArgs(["--bogus"])).toThrow("Unknown option: --bogus");
  });

  it("rejects --down with --reset", () => {
    expect(() => parseArgs(["--down", "--reset"])).toThrow(
      "Use only one of --down and --reset",
    );
  });
});

describe("confirmReset", () => {
  it("accepts y and Y", () => {
    expect(confirmReset("y")).toBe(true);
    expect(confirmReset("Y")).toBe(true);
  });

  it("trims the answer", () => {
    expect(confirmReset("  y  ")).toBe(true);
    expect(confirmReset("y\n")).toBe(true);
  });

  it("rejects everything else", () => {
    expect(confirmReset("")).toBe(false);
    expect(confirmReset("n")).toBe(false);
    expect(confirmReset("yes please")).toBe(false);
  });
});

describe("schemaCommand", () => {
  it("deploys migrations when a migration exists", () => {
    expect(schemaCommand(["init"])).toEqual(["prisma", "migrate", "deploy"]);
  });

  it("pushes the schema when there are no migrations", () => {
    expect(schemaCommand([])).toEqual(["prisma", "db", "push"]);
  });
});

describe("urlLines", () => {
  it("prints app, mailpit and jobs admin with jobs installed", () => {
    expect(
      urlLines({ MAILPIT_UI_PORT: 8045 }, "http://localhost:3000", ["jobs"]),
    ).toEqual([
      "App: http://localhost:3000",
      "Mailpit: http://localhost:8045",
      "Jobs admin: http://localhost:3000/admin/jobs",
    ]);
  });

  it("omits jobs admin without jobs", () => {
    expect(
      urlLines({ MAILPIT_UI_PORT: 8045 }, "http://localhost:3000", ["uploads"]),
    ).toEqual(["App: http://localhost:3000", "Mailpit: http://localhost:8045"]);
  });
});
