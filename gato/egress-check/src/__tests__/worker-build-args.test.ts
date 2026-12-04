import { describe, it } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { workerBuildArgs } from "../run.mts";

describe("workerBuildArgs", () => {
  it("builds the worker image from an absolute Dockerfile path inside the repo", () => {
    assert.deepStrictEqual(
      workerBuildArgs("gato-egress-local-jobs-worker:local", "/work/repo"),
      [
        "build",
        "-f",
        "/work/repo/docker/worker.Dockerfile",
        "-t",
        "gato-egress-local-jobs-worker:local",
        "/work/repo",
      ],
    );
  });

  it("normalizes a trailing slash in the Dockerfile path and keeps the context as given", () => {
    assert.deepStrictEqual(workerBuildArgs("ref:1", "/work/repo/"), [
      "build",
      "-f",
      "/work/repo/docker/worker.Dockerfile",
      "-t",
      "ref:1",
      "/work/repo/",
    ]);
  });

  it("passes an absolute -f value for an absolute repo path", () => {
    const args = workerBuildArgs("ref:1", "/work/repo");
    assert.equal(path.isAbsolute(args[2]), true);
    assert.equal(args[1], "-f");
  });

  it("uses the given reference as the tag", () => {
    assert.equal(workerBuildArgs("other:tag", "/a/b")[4], "other:tag");
  });
});
