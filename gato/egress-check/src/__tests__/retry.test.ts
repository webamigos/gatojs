import { beforeEach, describe, it, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { retried } from "../retry.ts";

const FIRST = new Error("502 from the registry");
const SECOND = new Error("the blob was dropped");
const THIRD = new Error("still down");

let calls = 0;
let waits: number[] = [];

function failingWith(...failures: Error[]): () => Promise<string> {
  return async () => {
    calls += 1;
    const failure = failures.shift();
    if (failure !== undefined) {
      throw failure;
    }
    return "pulled";
  };
}

async function wait(ms: number): Promise<void> {
  waits.push(ms);
}

function printedLines(context: TestContext): () => unknown[][] {
  const log = context.mock.method(console, "log", () => {});
  return () => log.mock.calls.map((call) => call.arguments);
}

beforeEach(() => {
  calls = 0;
  waits = [];
});

describe("retried", () => {
  it("returns the value of a first try that works, without a wait or a line", async (context) => {
    const printed = printedLines(context);

    const value = await retried("docker pull", failingWith(), { wait });

    assert.equal(value, "pulled");
    assert.equal(calls, 1);
    assert.deepStrictEqual(waits, []);
    assert.deepStrictEqual(printed(), []);
  });

  it("returns the value of the third try after two failures", async (context) => {
    const printed = printedLines(context);

    const value = await retried("docker pull", failingWith(FIRST, SECOND), {
      wait,
    });

    assert.equal(value, "pulled");
    assert.equal(calls, 3);
    assert.deepStrictEqual(waits, [15_000, 15_000]);
    assert.deepStrictEqual(printed(), [
      ["docker pull failed, trying again (2 of 3)"],
      ["docker pull failed, trying again (3 of 3)"],
    ]);
  });

  it("throws the last error after three failures", async (context) => {
    printedLines(context);

    await assert.rejects(
      retried("docker pull", failingWith(FIRST, SECOND, THIRD), { wait }),
      (error) => error === THIRD,
    );
    assert.equal(calls, 3);
    assert.deepStrictEqual(waits, [15_000, 15_000]);
  });

  it("throws the error at once when only one attempt is allowed", async (context) => {
    const printed = printedLines(context);

    await assert.rejects(
      retried("docker pull", failingWith(FIRST), { attempts: 1, wait }),
      (error) => error === FIRST,
    );
    assert.equal(calls, 1);
    assert.deepStrictEqual(waits, []);
    assert.deepStrictEqual(printed(), []);
  });

  it("uses the given number of attempts and delay", async (context) => {
    const printed = printedLines(context);

    const value = await retried("compose up", failingWith(FIRST), {
      attempts: 2,
      delayMs: 40,
      wait,
    });

    assert.equal(value, "pulled");
    assert.deepStrictEqual(waits, [40]);
    assert.deepStrictEqual(printed(), [
      ["compose up failed, trying again (2 of 2)"],
    ]);
  });

  it("waits for real when no wait is given", async (context) => {
    printedLines(context);
    const startedAt = performance.now();

    const value = await retried("docker pull", failingWith(FIRST), {
      delayMs: 50,
    });

    assert.equal(value, "pulled");
    assert.ok(performance.now() - startedAt >= 45);
  });
});
