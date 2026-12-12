// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkDevtoolsStripped } from "../check-devtools-stripped";

const roots: string[] = [];

function fixture(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "devtools-strip-"));
  roots.push(root);
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

const STUB_JS = {
  ".next/static/chunks/a.js": "x.displayName='__GATO_DEVTOOLS_STUB__'",
};
const NO_MARKER =
  "devtools check found no stub marker; refusing to report a clean build";

function mapOf(source: string): string {
  return JSON.stringify({ version: 3, sources: [source], mappings: "" });
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("checkDevtoolsStripped", () => {
  it("accepts a build with only the stub marker", () => {
    expect(checkDevtoolsStripped(fixture(STUB_JS))).toEqual({
      ok: true,
      problems: [],
    });
  });

  it("reports the client marker in a static chunk", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/b.js": "d.displayName='__GATO_DEVTOOLS_CLIENT__'",
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [".next/static/chunks/b.js: contains __GATO_DEVTOOLS_CLIENT__"],
    });
  });

  it("reports the client marker in a server chunk", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/server/chunks/e.js": "__GATO_DEVTOOLS_CLIENT__",
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [".next/server/chunks/e.js: contains __GATO_DEVTOOLS_CLIENT__"],
    });
  });

  it("reports the client marker that survives only in a source map", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/server/chunks/c.js.map":
        '{"sourcesContent":["__GATO_DEVTOOLS_CLIENT__"]}',
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [
        ".next/server/chunks/c.js.map: contains __GATO_DEVTOOLS_CLIENT__",
      ],
    });
  });

  it("reports a source map that lists the real client source", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/d.js.map": mapOf(
        "../../../src/features/devtools/client/dev-console.tsx",
      ),
    });

    const result = checkDevtoolsStripped(root);

    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain(".next/static/chunks/d.js.map");
    expect(result.problems[0]).toContain(
      "src/features/devtools/client/dev-console.tsx",
    );
  });

  it("does not report a source map that lists only the stub source", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/d.js.map": mapOf(
        "../../../src/features/devtools/client/stub.tsx",
      ),
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("refuses a clean report when no js file holds the stub marker", () => {
    const root = fixture({ ".next/static/chunks/a.js": "console.log(1)" });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [NO_MARKER],
    });
  });

  it("does not count a stub marker found only in a source map", () => {
    const root = fixture({
      ".next/static/chunks/a.js": "console.log(1)",
      ".next/static/chunks/a.js.map":
        '{"sourcesContent":["__GATO_DEVTOOLS_STUB__"]}',
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [NO_MARKER],
    });
  });

  it("counts a stub marker found under .next/server", () => {
    const root = fixture({
      ".next/server/chunks/a.js": "__GATO_DEVTOOLS_STUB__",
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("reports a missing .next directory", () => {
    const root = fixture({ "package.json": "{}" });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [".next not found; run next build first"],
    });
  });

  it("keeps a source map with only unrelated sources clean", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/f.js.map": mapOf("../../../src/app/page.tsx"),
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("still reports the client source when sources also hold a non-string entry", () => {
    const root = fixture(STUB_JS);
    const absolute = path.join(
      root,
      "src/features/devtools/client/dev-console.tsx",
    );
    fs.writeFileSync(
      path.join(root, ".next/static/chunks/g.js.map"),
      JSON.stringify({ version: 3, sources: [123, absolute], mappings: "" }),
    );

    const result = checkDevtoolsStripped(root);

    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toContain(".next/static/chunks/g.js.map");
  });

  it("reports a malformed source map as unreadable instead of skipping it", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/h.js.map": "{not json",
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [".next/static/chunks/h.js.map: unreadable source map"],
    });
  });

  it("ignores the client marker in files that are neither js nor map", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/notes.txt": "__GATO_DEVTOOLS_CLIENT__",
      ".next/server/manifest.json": '{"m":"__GATO_DEVTOOLS_CLIENT__"}',
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("does not count a stub marker found only in a non-js file", () => {
    const root = fixture({
      ".next/static/chunks/a.js": "console.log(1)",
      ".next/static/notes.txt": "__GATO_DEVTOOLS_STUB__",
      ".next/server/manifest.json": '{"m":"__GATO_DEVTOOLS_STUB__"}',
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [NO_MARKER],
    });
  });

  it("treats a source map whose only source is not a string as clean", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/static/chunks/i.js.map": JSON.stringify({
        version: 3,
        sources: [123],
        mappings: "",
      }),
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("ignores the client marker left by next dev and the build cache", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/dev/x.js": "__GATO_DEVTOOLS_CLIENT__",
      ".next/cache/y.js": "__GATO_DEVTOOLS_CLIENT__",
    });

    expect(checkDevtoolsStripped(root)).toEqual({ ok: true, problems: [] });
  });

  it("still reports the client marker under server and static next to dev leftovers", () => {
    const root = fixture({
      ...STUB_JS,
      ".next/dev/x.js": "__GATO_DEVTOOLS_CLIENT__",
      ".next/server/s.js": "__GATO_DEVTOOLS_CLIENT__",
      ".next/static/t.js": "__GATO_DEVTOOLS_CLIENT__",
    });

    expect(checkDevtoolsStripped(root).problems.sort()).toEqual([
      ".next/server/s.js: contains __GATO_DEVTOOLS_CLIENT__",
      ".next/static/t.js: contains __GATO_DEVTOOLS_CLIENT__",
    ]);
  });

  it("does not count a stub marker found only under .next/dev", () => {
    const root = fixture({
      ".next/static/chunks/a.js": "console.log(1)",
      ".next/dev/z.js": "__GATO_DEVTOOLS_STUB__",
    });

    expect(checkDevtoolsStripped(root)).toEqual({
      ok: false,
      problems: [NO_MARKER],
    });
  });
});
