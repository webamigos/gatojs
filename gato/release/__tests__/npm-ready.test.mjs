import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const scriptPath = fileURLToPath(new URL("../npm-ready.mjs", import.meta.url));

const GATO_CLI = "https://registry.npmjs.org/gato-cli";
const CREATE_GATO_APP = "https://registry.npmjs.org/create-gato-app";

const BOTH = [
  { name: "gato-cli", version: "0.48.0" },
  { name: "create-gato-app", version: "0.6.25" },
];

const HELD_BOTH = `Release held. Not on npm yet: gato-cli@0.48.0, create-gato-app@0.6.25.
For each package, in this order: push the tag if it is not pushed yet, then approve the staged version on npmjs.com.
git tag gato-cli@0.48.0 abc1234 && git push origin gato-cli@0.48.0
git tag create-gato-app@0.6.25 abc1234 && git push origin create-gato-app@0.6.25
The Release workflow checks again every 15 minutes.`;

const HELD_CREATE_GATO_APP = `Release held. Not on npm yet: create-gato-app@0.6.25.
For each package, in this order: push the tag if it is not pushed yet, then approve the staged version on npmjs.com.
git tag create-gato-app@0.6.25 abc1234 && git push origin create-gato-app@0.6.25
The Release workflow checks again every 15 minutes.`;

function load() {
  return import(pathToFileURL(scriptPath).href);
}

function json(body, status = 200) {
  return () => new Response(JSON.stringify(body), { status });
}

const gatoCliLive = json({
  name: "gato-cli",
  "dist-tags": { latest: "0.48.0" },
  versions: { "0.47.0": {}, "0.48.0": {} },
});
const createGatoAppLive = json({
  name: "create-gato-app",
  "dist-tags": { latest: "0.6.25" },
  versions: { "0.6.24": {}, "0.6.25": {} },
});
const gatoCliBehind = json({
  name: "gato-cli",
  "dist-tags": { latest: "0.47.0" },
  versions: { "0.47.0": {} },
});
const createGatoAppBehind = json({
  name: "create-gato-app",
  "dist-tags": { latest: "0.6.24" },
  versions: { "0.6.24": {} },
});
const notFound = json({ error: "Not found" }, 404);

function registry(answers) {
  const requests = [];
  const fetchImpl = async (url, init = {}) => {
    requests.push({
      url: String(url),
      accept: new Headers(init.headers).get("accept"),
    });
    const answer = answers[String(url)];
    assert.ok(answer, `unexpected request to ${String(url)}`);
    return answer(init);
  };
  return { fetchImpl, requests };
}

describe("npm-ready.mjs", () => {
  let rootDir;
  let outputFile;
  let summaryFile;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), "npm-ready-"));
    outputFile = join(rootDir, "output.txt");
    summaryFile = join(rootDir, "summary.md");
    writeFileSync(outputFile, "before=1\n");
    writeFileSync(summaryFile, "Earlier summary\n");
    declare("gato-cli", { name: "gato-cli", version: "0.48.0" });
    declare("create-gato-app", { name: "create-gato-app", version: "0.6.25" });
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  function declare(name, manifest) {
    mkdirSync(join(rootDir, "packages", name), { recursive: true });
    writeFileSync(
      join(rootDir, "packages", name, "package.json"),
      JSON.stringify(manifest),
    );
  }

  function environment() {
    return {
      GITHUB_SHA: "abc1234",
      GITHUB_OUTPUT: outputFile,
      GITHUB_STEP_SUMMARY: summaryFile,
    };
  }

  async function check(answers) {
    const { run } = await load();
    const { fetchImpl, requests } = registry(answers);
    const logged = [];
    const errors = [];
    const code = await run({
      rootDir,
      env: environment(),
      fetchImpl,
      log: (line) => logged.push(line),
      error: (line) => errors.push(line),
    });
    return {
      code,
      requests,
      logged: logged.join("\n"),
      errors,
      output: readFileSync(outputFile, "utf8"),
      summary: readFileSync(summaryFile, "utf8"),
    };
  }

  describe("declaredPackages", () => {
    it("reads gato-cli first, then create-gato-app", async () => {
      const { declaredPackages } = await load();

      assert.deepEqual(declaredPackages(rootDir), [
        { name: "gato-cli", version: "0.48.0" },
        { name: "create-gato-app", version: "0.6.25" },
      ]);
    });
  });

  describe("missingOnNpm", () => {
    it("misses nothing when npm has both versions", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl } = registry({
        [GATO_CLI]: gatoCliLive,
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      assert.deepEqual(await missingOnNpm(BOTH, fetchImpl), []);
    });

    it("reads the package list that npm install reads", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl, requests } = registry({
        [GATO_CLI]: gatoCliLive,
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      await missingOnNpm(BOTH, fetchImpl);

      assert.deepEqual(requests, [
        {
          url: "https://registry.npmjs.org/gato-cli",
          accept: "application/vnd.npm.install-v1+json",
        },
        {
          url: "https://registry.npmjs.org/create-gato-app",
          accept: "application/vnd.npm.install-v1+json",
        },
      ]);
    });

    it("keeps the order of the packages when both are missing", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl } = registry({
        [GATO_CLI]: gatoCliBehind,
        [CREATE_GATO_APP]: createGatoAppBehind,
      });

      assert.deepEqual(await missingOnNpm(BOTH, fetchImpl), [
        { name: "gato-cli", version: "0.48.0" },
        { name: "create-gato-app", version: "0.6.25" },
      ]);
    });

    it("misses 0.48.0 when npm has only 0.47.0 and 0.48.1", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl } = registry({
        [GATO_CLI]: json({
          "dist-tags": { latest: "0.48.1" },
          versions: { "0.47.0": {}, "0.48.1": {} },
        }),
      });

      assert.deepEqual(
        await missingOnNpm(
          [{ name: "gato-cli", version: "0.48.0" }],
          fetchImpl,
        ),
        [{ name: "gato-cli", version: "0.48.0" }],
      );
    });

    it("accepts a published version that is not latest", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl } = registry({
        [GATO_CLI]: json({
          "dist-tags": { latest: "0.49.0" },
          versions: { "0.48.0": {}, "0.49.0": {} },
        }),
      });

      assert.deepEqual(
        await missingOnNpm(
          [{ name: "gato-cli", version: "0.48.0" }],
          fetchImpl,
        ),
        [],
      );
    });

    it("misses a version named like an inherited property", async () => {
      const { missingOnNpm } = await load();
      const { fetchImpl } = registry({ [GATO_CLI]: gatoCliLive });

      assert.deepEqual(
        await missingOnNpm(
          [{ name: "gato-cli", version: "constructor" }],
          fetchImpl,
        ),
        [{ name: "gato-cli", version: "constructor" }],
      );
    });
  });

  describe("heldMessage", () => {
    it("names both packages and their commands in the publishing order", async () => {
      const { heldMessage } = await load();

      assert.equal(heldMessage(BOTH, "abc1234"), HELD_BOTH);
    });

    it("names only the missing package", async () => {
      const { heldMessage } = await load();

      assert.equal(
        heldMessage(
          [{ name: "create-gato-app", version: "0.6.25" }],
          "abc1234",
        ),
        HELD_CREATE_GATO_APP,
      );
    });
  });

  describe("run", () => {
    it("is ready when npm has both packages", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliLive,
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      assert.equal(result.code, 0);
      assert.equal(result.output, "before=1\nready=true\n");
      assert.equal(
        result.logged,
        "gato-cli@0.48.0 and create-gato-app@0.6.25 are on npm.",
      );
      assert.deepEqual(result.errors, []);
      assert.ok(!result.summary.includes("Release held"));
    });

    it("holds the release and says what to do when npm has neither", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliBehind,
        [CREATE_GATO_APP]: createGatoAppBehind,
      });

      assert.equal(result.code, 0);
      assert.equal(result.output, "before=1\nready=false\n");
      assert.ok(result.logged.includes(HELD_BOTH), result.logged);
      assert.ok(result.summary.startsWith("Earlier summary\n"));
      assert.ok(result.summary.includes(HELD_BOTH), result.summary);
      assert.deepEqual(result.errors, []);
    });

    it("warns about a held release in the run", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliBehind,
        [CREATE_GATO_APP]: createGatoAppBehind,
      });

      assert.ok(
        result.logged
          .split("\n")
          .includes(
            "::warning title=Release held::Not on npm yet: gato-cli@0.48.0, create-gato-app@0.6.25",
          ),
        result.logged,
      );
    });

    it("holds the release for create-gato-app alone", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliLive,
        [CREATE_GATO_APP]: createGatoAppBehind,
      });

      assert.equal(result.code, 0);
      assert.equal(result.output, "before=1\nready=false\n");
      assert.ok(result.logged.includes(HELD_CREATE_GATO_APP), result.logged);
      assert.ok(result.summary.includes(HELD_CREATE_GATO_APP), result.summary);
      assert.ok(!result.logged.includes("git tag gato-cli@0.48.0"));
      assert.ok(!result.summary.includes("git tag gato-cli@0.48.0"));
    });

    it("holds the release when npm does not know a package", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliLive,
        [CREATE_GATO_APP]: notFound,
      });

      assert.equal(result.code, 0);
      assert.equal(result.output, "before=1\nready=false\n");
      assert.ok(result.logged.includes(HELD_CREATE_GATO_APP), result.logged);
    });

    it("fails on a 503 for gato-cli, even with the version in the body", async () => {
      const result = await check({
        [GATO_CLI]: json({ versions: { "0.48.0": {} } }, 503),
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.deepEqual(result.errors, [
        "npm returned 503 for gato-cli; nothing was released.",
      ]);
    });

    it("fails on a 503 for create-gato-app, even when gato-cli is missing", async () => {
      const result = await check({
        [GATO_CLI]: gatoCliBehind,
        [CREATE_GATO_APP]: json({}, 503),
      });

      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.deepEqual(result.errors, [
        "npm returned 503 for create-gato-app; nothing was released.",
      ]);
    });

    it("fails when the connection is reset", async () => {
      const result = await check({
        [GATO_CLI]: () => {
          throw new TypeError("fetch failed", {
            cause: Object.assign(new Error("read ECONNRESET"), {
              code: "ECONNRESET",
            }),
          });
        },
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], /^Could not reach npm for gato-cli/);
    });

    it("fails when the connection is lost in the middle of the answer", async () => {
      const result = await check({
        [GATO_CLI]: () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.error(new TypeError("terminated"));
              },
            }),
          ),
        [CREATE_GATO_APP]: createGatoAppLive,
      });

      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.equal(result.errors.length, 1);
    });

    for (const [label, body] of [
      ["{}", "{}"],
      ["null", "null"],
      ["versions that are null", '{"versions":null}'],
      ["text that is not JSON", "<html>Bad gateway</html>"],
    ]) {
      it(`fails when npm answers 200 with ${label}`, async () => {
        const result = await check({
          [GATO_CLI]: () => new Response(body, { status: 200 }),
          [CREATE_GATO_APP]: createGatoAppLive,
        });

        assert.equal(result.code, 1);
        assert.equal(result.output, "before=1\n");
        assert.deepEqual(result.errors, [
          "npm returned an unexpected answer for gato-cli; nothing was released.",
        ]);
      });
    }

    it("fails without asking npm when gato-cli declares no version", async () => {
      declare("gato-cli", { name: "gato-cli" });

      const result = await check({});

      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.deepEqual(result.errors, [
        "packages/gato-cli/package.json has no version",
      ]);
      assert.deepEqual(result.requests, []);
    });
  });

  describe("the timeout", () => {
    let originalTimeout;

    beforeEach(() => {
      mock.timers.enable({ apis: ["setTimeout"] });
      originalTimeout = AbortSignal.timeout;
      // WHY: the mocked clock does not drive AbortSignal.timeout in Node 22, so it is rebuilt on setTimeout.
      AbortSignal.timeout = (milliseconds) => {
        const controller = new AbortController();
        setTimeout(
          () =>
            controller.abort(
              new DOMException("The operation timed out", "TimeoutError"),
            ),
          milliseconds,
        );
        return controller.signal;
      };
    });

    afterEach(() => {
      AbortSignal.timeout = originalTimeout;
      mock.timers.reset();
    });

    function nextTurn() {
      return new Promise((resolve) => setImmediate(resolve));
    }

    it("gives up on a silent npm after 10 seconds and not earlier", async () => {
      await load();
      let settled = false;
      const pending = check({
        [GATO_CLI]: ({ signal }) =>
          new Promise((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(signal.reason));
          }),
        [CREATE_GATO_APP]: createGatoAppLive,
      }).then((result) => {
        settled = true;
        return result;
      });
      await nextTurn();
      await nextTurn();

      mock.timers.tick(9_999);
      await nextTurn();
      await nextTurn();
      assert.equal(settled, false);

      mock.timers.tick(1);
      await nextTurn();
      await nextTurn();
      assert.equal(settled, true, "still waiting after 10 seconds");

      const result = await pending;
      assert.equal(result.code, 1);
      assert.equal(result.output, "before=1\n");
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0], /^Could not reach npm for gato-cli/);
    });
  });

  describe("run directly", () => {
    function runDirectly(answers) {
      const preload = join(rootDir, "fetch-stub.mjs");
      writeFileSync(
        preload,
        `const answers = ${JSON.stringify(answers)};
globalThis.fetch = async (url) => {
  const answer = answers[String(url)];
  if (!answer) throw new TypeError("fetch failed");
  return new Response(JSON.stringify(answer.body), { status: answer.status });
};
`,
      );
      return spawnSync(
        process.execPath,
        ["--import", pathToFileURL(preload).href, scriptPath],
        {
          cwd: rootDir,
          env: { ...process.env, ...environment() },
          encoding: "utf8",
        },
      );
    }

    it("exits 0 and reports ready for the checkout in the working directory", () => {
      const result = runDirectly({
        [GATO_CLI]: { status: 200, body: { versions: { "0.48.0": {} } } },
        [CREATE_GATO_APP]: {
          status: 200,
          body: { versions: { "0.6.25": {} } },
        },
      });

      assert.equal(result.status, 0, result.stderr);
      assert.equal(
        result.stdout,
        "gato-cli@0.48.0 and create-gato-app@0.6.25 are on npm.\n",
      );
      assert.equal(readFileSync(outputFile, "utf8"), "before=1\nready=true\n");
    });

    it("exits 0 and reports a held release", () => {
      const result = runDirectly({
        [GATO_CLI]: { status: 404, body: {} },
        [CREATE_GATO_APP]: { status: 404, body: {} },
      });

      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes(HELD_BOTH), result.stdout);
      assert.equal(readFileSync(outputFile, "utf8"), "before=1\nready=false\n");
    });

    it("exits 1 with the error on stderr when npm fails", () => {
      const result = runDirectly({
        [GATO_CLI]: { status: 503, body: {} },
        [CREATE_GATO_APP]: {
          status: 200,
          body: { versions: { "0.6.25": {} } },
        },
      });

      assert.equal(result.status, 1);
      assert.equal(
        result.stderr,
        "npm returned 503 for gato-cli; nothing was released.\n",
      );
      assert.equal(readFileSync(outputFile, "utf8"), "before=1\n");
    });
  });
});
