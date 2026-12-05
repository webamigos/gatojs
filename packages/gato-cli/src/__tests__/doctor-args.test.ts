import { describe, expect, it } from "vitest";
import { parseDoctorArgs } from "../args.js";
import { usage } from "../cli.js";

function messageOf(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected the call to throw");
}

describe("parseDoctorArgs with --jobs", () => {
  it("--jobs gives jobs true and files false", () => {
    expect(parseDoctorArgs(["--jobs"])).toEqual({
      files: false,
      jobs: true,
      agents: false,
    });
  });

  it("--files gives files true and jobs false", () => {
    expect(parseDoctorArgs(["--files"])).toEqual({
      files: true,
      jobs: false,
      agents: false,
    });
  });

  it("--files --jobs gives both", () => {
    expect(parseDoctorArgs(["--files", "--jobs"])).toEqual({
      files: true,
      jobs: true,
      agents: false,
    });
  });

  it("--jobs --files in the other order gives both", () => {
    expect(parseDoctorArgs(["--jobs", "--files"])).toEqual({
      files: true,
      jobs: true,
      agents: false,
    });
  });

  it("without a flag throws the message naming --files, --jobs or --agents", () => {
    expect(messageOf(() => parseDoctorArgs([]))).toBe(
      "Run gato doctor with --files, --jobs or --agents",
    );
  });

  it("rejects an extra positional argument next to --jobs", () => {
    expect(messageOf(() => parseDoctorArgs(["--jobs", "x"]))).toBe(
      "Unexpected argument: x",
    );
  });

  it("rejects an unknown option next to --jobs", () => {
    expect(messageOf(() => parseDoctorArgs(["--jobs", "--foo"]))).toBe(
      "Unknown option: --foo",
    );
  });

  it("rejects a value given to --jobs", () => {
    expect(messageOf(() => parseDoctorArgs(["--jobs=1"]))).toBe(
      "Option --jobs takes no value",
    );
  });
});

describe("usage for doctor", () => {
  it("npm usage lists doctor --files | --jobs | --agents", () => {
    expect(usage("npm").split("\n")).toContain(
      "  gato doctor --files | --jobs | --agents",
    );
  });

  it("bundle usage lists doctor --files | --jobs | --agents", () => {
    expect(usage("bundle").split("\n")).toContain(
      "  npm run gato -- doctor --files | --jobs | --agents",
    );
  });
});

describe("parseDoctorArgs with --agents", () => {
  it("--agents gives agents true and the others false", () => {
    expect(parseDoctorArgs(["--agents"])).toEqual({
      files: false,
      jobs: false,
      agents: true,
    });
  });

  it("--agents --files gives both", () => {
    expect(parseDoctorArgs(["--agents", "--files"])).toEqual({
      files: true,
      jobs: false,
      agents: true,
    });
  });

  it("--files --jobs --agents gives all three", () => {
    expect(parseDoctorArgs(["--files", "--jobs", "--agents"])).toEqual({
      files: true,
      jobs: true,
      agents: true,
    });
  });

  it("rejects a value given to --agents", () => {
    expect(messageOf(() => parseDoctorArgs(["--agents=1"]))).toBe(
      "Option --agents takes no value",
    );
  });

  it("rejects an extra positional argument next to --agents", () => {
    expect(messageOf(() => parseDoctorArgs(["--agents", "x"]))).toBe(
      "Unexpected argument: x",
    );
  });
});
