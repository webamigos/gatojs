import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import { parseProjectEnv, readProjectEnv } from "../project-env.js";

afterEach(async () => {
  await removeTempDirs();
});

describe("parseProjectEnv", () => {
  it("reads an unquoted value", () => {
    expect(parseProjectEnv("A=1")).toEqual({ A: "1" });
  });

  it("strips double quotes", () => {
    expect(parseProjectEnv('A="x y"')).toEqual({ A: "x y" });
  });

  it("strips single quotes", () => {
    expect(parseProjectEnv("A='x y'")).toEqual({ A: "x y" });
  });

  it("keeps a value with a quote on the opening side only", () => {
    expect(parseProjectEnv('A="x')).toEqual({ A: '"x' });
    expect(parseProjectEnv("A='x")).toEqual({ A: "'x" });
  });

  it("keeps a value with a quote on the closing side only", () => {
    expect(parseProjectEnv('A=x"')).toEqual({ A: 'x"' });
  });

  it("keeps mismatched quotes", () => {
    expect(parseProjectEnv("A=\"x'")).toEqual({ A: "\"x'" });
  });

  it("treats a lone quote character as the value, not as an empty one", () => {
    expect(parseProjectEnv('A="')).toEqual({ A: '"' });
    expect(parseProjectEnv("A='")).toEqual({ A: "'" });
  });

  it("strips only quote characters from the ends of a value", () => {
    expect(parseProjectEnv("A=aba")).toEqual({ A: "aba" });
    expect(parseProjectEnv("A=xx")).toEqual({ A: "xx" });
  });

  it("strips only the outer quotes", () => {
    expect(parseProjectEnv('A="a"b"')).toEqual({ A: 'a"b' });
  });

  it("trims whitespace around the value", () => {
    expect(parseProjectEnv("A=  1  ")).toEqual({ A: "1" });
    expect(parseProjectEnv('A=  "x y"  ')).toEqual({ A: "x y" });
  });

  it("accepts whitespace around the name and the equals sign", () => {
    expect(parseProjectEnv("  A = 1")).toEqual({ A: "1" });
  });

  it("accepts the export prefix", () => {
    expect(parseProjectEnv("export A=1")).toEqual({ A: "1" });
  });

  it("does not treat a name starting with export as the prefix", () => {
    expect(parseProjectEnv("exportA=1")).toEqual({ exportA: "1" });
  });

  it("reads lines with CRLF endings without a carriage return in the value", () => {
    expect(parseProjectEnv("A=1\r\nB=2\r\n")).toEqual({ A: "1", B: "2" });
  });

  it("reads lines with LF endings", () => {
    expect(parseProjectEnv("A=1\nB=2\n")).toEqual({ A: "1", B: "2" });
  });

  it("ignores comments and blank lines", () => {
    expect(parseProjectEnv("# A=1\n\n  # B=2\nC=3\n")).toEqual({ C: "3" });
  });

  it("reads an empty value as an empty string", () => {
    expect(parseProjectEnv("A=")).toEqual({ A: "" });
    expect(parseProjectEnv('A=""')).toEqual({ A: "" });
  });

  it("ignores a line without an equals sign", () => {
    expect(parseProjectEnv("A\nB=2")).toEqual({ B: "2" });
  });

  it("ignores a line with an empty name", () => {
    expect(parseProjectEnv("=1")).toEqual({});
  });

  it("ignores a name that starts with a digit or has a dash", () => {
    expect(parseProjectEnv("1A=1\nA-B=2")).toEqual({});
  });

  it("accepts digits and underscores in a name", () => {
    expect(parseProjectEnv("_A_1=1")).toEqual({ _A_1: "1" });
  });

  it("keeps everything after the first equals sign in the value", () => {
    expect(parseProjectEnv("A=b=c")).toEqual({ A: "b=c" });
  });

  it("lets a later assignment win", () => {
    expect(parseProjectEnv("A=1\nA=2")).toEqual({ A: "2" });
  });

  it("returns an empty object for empty text", () => {
    expect(parseProjectEnv("")).toEqual({});
  });
});

describe("readProjectEnv", () => {
  it("reads .env from the project directory", async () => {
    const dir = await makeTempDir();
    await writeFile(join(dir, ".env"), "A=zażółć\nB='x y'\n");
    expect(await readProjectEnv(dir)).toEqual({ A: "zażółć", B: "x y" });
  });

  it("returns an empty object when .env is missing", async () => {
    expect(await readProjectEnv(await makeTempDir())).toEqual({});
  });

  it("returns an empty object when .env is a directory", async () => {
    const dir = await makeTempDir();
    await mkdir(join(dir, ".env"));
    expect(await readProjectEnv(dir)).toEqual({});
  });
});
