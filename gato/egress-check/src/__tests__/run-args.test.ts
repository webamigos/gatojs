import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bridgeFor, parseArgs } from "../run.mts";

describe("parseArgs jobs leg", () => {
  it("defaults to no jobs leg and the plain project name", () => {
    const options = parseArgs([]);
    assert.equal(options.jobs, false);
    assert.equal(options.project, "gato-egress-local");
    assert.equal(options.workerImage, undefined);
  });

  it("names the project after the jobs leg when --jobs is given", () => {
    const options = parseArgs(["--jobs"]);
    assert.equal(options.jobs, true);
    assert.equal(options.project, "gato-egress-local-jobs");
  });

  it("combines the s3 storage with the jobs leg in the project name", () => {
    const options = parseArgs(["--storage", "s3", "--jobs"]);
    assert.equal(options.storage, "s3");
    assert.equal(options.jobs, true);
    assert.equal(options.project, "gato-egress-s3-jobs");
  });

  it("keeps the s3 project name without jobs distinct from the jobs one", () => {
    assert.equal(parseArgs(["--storage", "s3"]).project, "gato-egress-s3");
  });

  it("lets --project override the jobs project name", () => {
    const options = parseArgs(["--jobs", "--project", "x"]);
    assert.equal(options.jobs, true);
    assert.equal(options.project, "x");
  });

  it("parses --worker-image into workerImage", () => {
    assert.equal(
      parseArgs(["--jobs", "--worker-image", "ghcr.io/acme/worker:1"])
        .workerImage,
      "ghcr.io/acme/worker:1",
    );
  });

  it("rejects --worker-image without a value", () => {
    assert.throws(() => parseArgs(["--worker-image"]), {
      message: "--worker-image needs a value",
    });
  });

  it("rejects --worker-image followed by another option", () => {
    assert.throws(() => parseArgs(["--worker-image", "--jobs"]), {
      message: "--worker-image needs a value",
    });
  });

  it("still rejects an unknown option", () => {
    assert.throws(() => parseArgs(["--jobs", "--bogus"]), {
      message: "unknown option: --bogus",
    });
  });

  it("keeps the existing options working next to --jobs", () => {
    const options = parseArgs([
      "--jobs",
      "--keep",
      "--image",
      "app:1",
      "--subnet",
      "10.9.0.0/24",
    ]);
    assert.equal(options.keep, true);
    assert.equal(options.image, "app:1");
    assert.equal(options.subnet, "10.9.0.0/24");
  });
});

describe("bridgeFor", () => {
  it("returns the plain bridge names without the jobs leg", () => {
    assert.equal(bridgeFor("local"), "gato-egr-local");
    assert.equal(bridgeFor("s3"), "gato-egr-s3");
    assert.equal(bridgeFor("local", false), "gato-egr-local");
  });

  it("returns short distinct bridge names for the jobs leg", () => {
    assert.equal(bridgeFor("local", true), "gato-egr-jobs");
    assert.equal(bridgeFor("s3", true), "gato-egr-s3j");
  });

  it("keeps every bridge name within the 15 character interface limit", () => {
    for (const name of [
      bridgeFor("local"),
      bridgeFor("s3"),
      bridgeFor("local", true),
      bridgeFor("s3", true),
    ]) {
      assert.ok(name.length <= 15, name);
    }
  });

  it("never reuses a bridge name between legs", () => {
    const names = [
      bridgeFor("local"),
      bridgeFor("s3"),
      bridgeFor("local", true),
      bridgeFor("s3", true),
    ];
    assert.equal(new Set(names).size, 4);
  });
});
