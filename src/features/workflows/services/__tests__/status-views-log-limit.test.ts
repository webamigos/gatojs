import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});

import { captureLogs, type LogCapture } from "@/test/logs";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { getStatusViews, statusView } from "../../server";

let logs: LogCapture;

beforeEach(() => {
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

// WHY: the limit counts for the whole process, so this file has one test and no other status.
describe("the log of unknown statuses", () => {
  it("stops after 1000 different names, and the status is still shown", async () => {
    const views = await getStatusViews(requestWorkflow);
    for (let index = 1; index <= 1000; index += 1) {
      statusView(views, `old-${index}`);
    }

    expect(logs.records).toHaveLength(1000);
    expect(logs.records.at(-1)?.attributes).toMatchObject({
      code: "WORKFLOW_STATUS_UNKNOWN",
      status: "old-1000",
    });

    expect(statusView(views, "old-1001")).toStrictEqual({
      label: "old-1001",
      badge: "outline",
    });
    expect(logs.records).toHaveLength(1000);
  });
});
