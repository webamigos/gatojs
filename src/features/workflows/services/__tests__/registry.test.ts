import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoiceWorkflow,
  type InvoiceWorkflow,
} from "../../__tests__/invoice-workflow-fixture";
import { requestWorkflow } from "../../__tests__/request-workflow-fixture";
import {
  defineWorkflows,
  registered,
  type RegisteredWorkflow,
} from "../../register";
import { registeredWorkflows } from "../registry";

const { registry } = vi.hoisted(() => ({
  registry: {
    loads: 0,
    entries: [] as {
      module: string;
      value: { load: () => Promise<{ workflows: readonly unknown[] }> };
    }[],
  },
}));

vi.mock("@/server-registry.generated", () => {
  registry.loads += 1;
  return {
    gatoConfig: {},
    get moduleWorkflows() {
      return registry.entries;
    },
  };
});

const loadsAfterImport = registry.loads;

const EVENT = "invoices.invoice-transitioned" as never;

function invoiceEntry(
  workflow: InvoiceWorkflow = invoiceWorkflow,
): RegisteredWorkflow {
  return registered({
    workflow,
    labelKey: "invoice",
    event: EVENT,
    describe: ({ id, email }) => ({ label: email, href: `/invoices/${id}` }),
    where: ({ userId }) => ({ inviterId: userId ?? "nobody" }),
  });
}

function requestEntry(): RegisteredWorkflow {
  return registered({
    workflow: requestWorkflow,
    labelKey: "request",
    event: "requests.request-transitioned" as never,
    describe: ({ id }) => ({ label: id, href: `/requests/${id}` }),
  });
}

function loaded(entries: readonly RegisteredWorkflow[]) {
  return { load: async () => ({ workflows: entries }) };
}

async function keysOf(
  features: Record<string, () => RegisteredWorkflow[]>,
): Promise<string[]> {
  registry.entries = Object.entries(features).map(([module, entries]) => ({
    module,
    value: loaded(defineWorkflows(entries())),
  }));
  return (await registeredWorkflows()).map(({ workflow }) => workflow.key);
}

beforeEach(() => {
  registry.entries = [];
});

describe("the list of registered workflows", () => {
  it("loads the server registry on the first read, not when a feature registers", async () => {
    expect(loadsAfterImport).toBe(0);

    await registeredWorkflows();

    expect(registry.loads).toBe(1);
  });

  it("is empty when no feature registers a workflow, also when workflows are defined", async () => {
    expect(invoiceWorkflow.key).toBe("invoices.invoice");
    expect(await registeredWorkflows()).toEqual([]);
  });

  it("has the workflows of all features in the order of the registry", async () => {
    expect(
      await keysOf({
        requests: () => [requestEntry()],
        invoices: () => [
          invoiceEntry(),
          invoiceEntry({ ...invoiceWorkflow, key: "invoices.credit-note" }),
        ],
      }),
    ).toEqual(["requests.sample", "invoices.invoice", "invoices.credit-note"]);
  });

  it("keeps the order of the registry when the first feature loads last", async () => {
    let finishRequests = () => {};
    const requestsAreLoaded = new Promise<void>((resolve) => {
      finishRequests = resolve;
    });
    registry.entries = [
      {
        module: "requests",
        value: {
          load: async () => {
            await requestsAreLoaded;
            return { workflows: [requestEntry()] };
          },
        },
      },
      { module: "invoices", value: loaded([invoiceEntry()]) },
    ];
    const list = registeredWorkflows();
    setTimeout(finishRequests, 5);

    expect((await list).map(({ workflow }) => workflow.key)).toEqual([
      "requests.sample",
      "invoices.invoice",
    ]);
  });

  it("fails with the error of a registration that cannot load", async () => {
    registry.entries = [
      { module: "invoices", value: loaded([invoiceEntry()]) },
      {
        module: "requests",
        value: { load: () => Promise.reject(new Error("requests are broken")) },
      },
    ];

    await expect(registeredWorkflows()).rejects.toThrow(
      new Error("requests are broken"),
    );
  });

  it("keeps everything that the feature registered", async () => {
    registry.entries = [
      { module: "invoices", value: loaded(defineWorkflows([invoiceEntry()])) },
      { module: "requests", value: loaded(defineWorkflows([requestEntry()])) },
    ];
    const [invoice, request] = await registeredWorkflows();

    expect(invoice.workflow).toBe(invoiceWorkflow);
    expect(invoice.labelKey).toBe("invoice");
    expect(invoice.event).toBe("invoices.invoice-transitioned");
    expect(
      invoice.describe({ id: "inv-1", email: "FV/2027/03/1" } as never),
    ).toEqual({ label: "FV/2027/03/1", href: "/invoices/inv-1" });
    expect(invoice.where?.({ userId: "user-1" })).toEqual({
      inviterId: "user-1",
    });
    expect(invoice.where?.({ userId: null })).toEqual({ inviterId: "nobody" });
    expect(request.where).toBeUndefined();
  });

  it("is the same on every read", async () => {
    const features = { invoices: () => [invoiceEntry()] };

    expect(await keysOf(features)).toEqual(["invoices.invoice"]);
    expect(await keysOf(features)).toEqual(["invoices.invoice"]);
    expect(
      (await registeredWorkflows()).map(({ labelKey }) => labelKey),
    ).toEqual(["invoice"]);
  });
});

describe("a wrong registration", () => {
  it("is refused when a feature registers one workflow twice", async () => {
    await expect(
      keysOf({ invoices: () => [invoiceEntry(), invoiceEntry()] }),
    ).rejects.toThrow(
      new Error("workflow invoices.invoice is registered twice"),
    );
  });

  it("is refused when two definitions share a key", async () => {
    await expect(
      keysOf({
        requests: () => [requestEntry()],
        invoices: () => [invoiceEntry(), invoiceEntry({ ...invoiceWorkflow })],
      }),
    ).rejects.toThrow(
      new Error("workflow invoices.invoice is registered twice"),
    );
  });

  it("is refused when the workflow belongs to another feature", async () => {
    await expect(keysOf({ requests: () => [invoiceEntry()] })).rejects.toThrow(
      new Error("workflow invoices.invoice is registered by requests"),
    );
  });

  it("names the wrong feature when the owner registers the workflow too", async () => {
    await expect(
      keysOf({
        invoices: () => [invoiceEntry()],
        requests: () => [requestEntry(), invoiceEntry()],
      }),
    ).rejects.toThrow(
      new Error("workflow invoices.invoice is registered by requests"),
    );
  });

  it("does not take a feature whose name only starts the same for the owner", async () => {
    await expect(
      keysOf({
        invoices: () => [
          invoiceEntry({
            ...invoiceWorkflow,
            key: "invoices-archive.batch",
            module: "invoices-archive",
          }),
        ],
      }),
    ).rejects.toThrow(
      new Error("workflow invoices-archive.batch is registered by invoices"),
    );
  });

  it("is refused again on the next read", async () => {
    registry.entries = [
      { module: "requests", value: loaded([invoiceEntry()]) },
    ];

    await expect(registeredWorkflows()).rejects.toThrow(
      "workflow invoices.invoice is registered by requests",
    );
    await expect(registeredWorkflows()).rejects.toThrow(
      "workflow invoices.invoice is registered by requests",
    );
  });
});
