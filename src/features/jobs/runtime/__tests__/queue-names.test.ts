// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import { jobsPrefix, queueNameFor } from "../queue-names";

const jobKey = fc
  .tuple(
    fc.stringMatching(/^[a-z0-9-]{1,20}$/),
    fc.stringMatching(/^[a-z0-9-]{1,20}$/),
  )
  .map(([module, name]) => `${module}.${name}`);

describe("queueNameFor", () => {
  it("is the job key itself", () => {
    expect(queueNameFor("audit-logs.prune")).toBe("audit-logs.prune");
    expect(queueNameFor("jobs.outbox-prune")).toBe("jobs.outbox-prune");
  });

  test.prop([jobKey])("returns any job key unchanged", (key) => {
    expect(queueNameFor(key)).toBe(key);
  });
});

describe("jobsPrefix", () => {
  it("is JOBS_PREFIX", () => {
    expect(jobsPrefix({ JOBS_PREFIX: "acme" })).toBe("acme");
    expect(jobsPrefix({ JOBS_PREFIX: "gato-project" })).toBe("gato-project");
  });

  test.prop([fc.stringMatching(/^[a-z0-9_-]{1,30}$/)])(
    "returns any valid prefix unchanged",
    (prefix) => {
      expect(jobsPrefix({ JOBS_PREFIX: prefix })).toBe(prefix);
    },
  );
});
