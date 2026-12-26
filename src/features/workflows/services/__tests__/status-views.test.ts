import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/request-intl-fixture");
  return serverIntl;
});

import { captureLogs, type LogCapture } from "@/test/logs";
import { paymentWorkflow } from "../../__tests__/payment-workflow-fixture";
import { requestLocale } from "../../__tests__/request-intl-fixture";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import { getStatusViews, statusView } from "../../server";

let logs: LogCapture;

beforeEach(() => {
  requestLocale.value = "en";
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

function unknownStatusLogs() {
  return logs.records
    .map(({ attributes }) => attributes)
    .filter(({ code }) => code === "WORKFLOW_STATUS_UNKNOWN");
}

describe("getStatusViews", () => {
  it("has a label and a badge for every declared status", async () => {
    expect(await getStatusViews(requestWorkflow)).toStrictEqual({
      draft: { label: "Draft", badge: "secondary" },
      submitted: { label: "Submitted", badge: "info" },
      approved: { label: "Approved", badge: "success" },
      cancelled: { label: "Cancelled", badge: "destructive" },
    });
  });

  it("follows the language of each request", async () => {
    requestLocale.value = "pl";
    const polish = await getStatusViews(requestWorkflow);
    requestLocale.value = "en";
    const english = await getStatusViews(requestWorkflow);

    expect(polish).toStrictEqual({
      draft: { label: "Szkic", badge: "secondary" },
      submitted: { label: "Złożony", badge: "info" },
      approved: { label: "Zatwierdzony", badge: "success" },
      cancelled: { label: "Anulowany", badge: "destructive" },
    });
    expect(english.draft).toStrictEqual({ label: "Draft", badge: "secondary" });
  });

  it("includes a retired status and labels from a group of messages", async () => {
    expect(await getStatusViews(paymentWorkflow)).toStrictEqual({
      submitted: { label: "Waiting", badge: "warning" },
      paid: { label: "Paid", badge: "violet" },
      approved: { label: "Approved", badge: "cyan" },
    });
  });

  it("is plain data that a page can send to the browser", async () => {
    const views = await getStatusViews(requestWorkflow);

    expect(JSON.parse(JSON.stringify(views))).toStrictEqual({
      draft: { label: "Draft", badge: "secondary" },
      submitted: { label: "Submitted", badge: "info" },
      approved: { label: "Approved", badge: "success" },
      cancelled: { label: "Cancelled", badge: "destructive" },
    });
    expect(structuredClone(views)).toStrictEqual(views);
  });
});

describe("statusView", () => {
  it("is the view of a declared status, without a log entry", async () => {
    const views = await getStatusViews(requestWorkflow);

    expect(statusView(views, "draft")).toStrictEqual({
      label: "Draft",
      badge: "secondary",
    });
    expect(unknownStatusLogs()).toEqual([]);
  });

  it("shows an unknown status with its raw name and logs it once, not once per row", async () => {
    const views = await getStatusViews(requestWorkflow);

    const rows = [
      statusView(views, "old"),
      statusView(views, "old"),
      statusView(await getStatusViews(requestWorkflow), "old"),
    ];

    expect(rows).toStrictEqual([
      { label: "old", badge: "outline" },
      { label: "old", badge: "outline" },
      { label: "old", badge: "outline" },
    ]);
    expect(unknownStatusLogs()).toEqual([
      expect.objectContaining({ workflow: "requests.request", status: "old" }),
    ]);
  });

  it("logs an unknown status as a warning", async () => {
    statusView(await getStatusViews(requestWorkflow), "outdated");

    expect(logs.records.map(({ level }) => level)).toEqual(["warn"]);
  });

  it("logs every unknown name", async () => {
    const views = await getStatusViews(requestWorkflow);

    statusView(views, "older");
    statusView(views, "oldest");
    statusView(views, "older");

    expect(unknownStatusLogs()).toEqual([
      expect.objectContaining({ status: "older" }),
      expect.objectContaining({ status: "oldest" }),
    ]);
  });

  it("logs the same unknown name once for each workflow", async () => {
    const requests = await getStatusViews(requestWorkflow);
    const payments = await getStatusViews(paymentWorkflow);

    statusView(requests, "archived");
    statusView(payments, "archived");
    statusView(requests, "archived");
    statusView(payments, "archived");

    expect(unknownStatusLogs()).toEqual([
      expect.objectContaining({
        workflow: "requests.request",
        status: "archived",
      }),
      expect.objectContaining({
        workflow: "requests.payment",
        status: "archived",
      }),
    ]);
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "does not take %s for a declared status",
    async (status) => {
      const views = await getStatusViews(requestWorkflow);

      expect(statusView(views, status)).toStrictEqual({
        label: status,
        badge: "outline",
      });
      expect(unknownStatusLogs()).toEqual([
        expect.objectContaining({ workflow: "requests.request", status }),
      ]);
    },
  );

  it("works on a copy of the views", async () => {
    const views = structuredClone(await getStatusViews(requestWorkflow));

    expect(statusView(views, "approved")).toStrictEqual({
      label: "Approved",
      badge: "success",
    });
    expect(statusView(views, "copied")).toStrictEqual({
      label: "copied",
      badge: "outline",
    });
  });

  test.prop([
    fc
      .string()
      .filter(
        (name) =>
          !["draft", "submitted", "approved", "cancelled"].includes(name),
      ),
  ])("keeps every undeclared name as it is", async (status) => {
    const views = await getStatusViews(requestWorkflow);

    expect(statusView(views, status)).toStrictEqual({
      label: status,
      badge: "outline",
    });
  });
});
