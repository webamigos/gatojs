import { Client } from "pg";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../__tests__/waiting-access-fixture");
  return { modules: waitingModules };
});
vi.mock("next-intl/server", () => {
  throw new Error("the worker has no next-intl/server");
});

import type { PermissionKey } from "@/extension-points.generated";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  DEPARTMENT,
  withInvoiceApprove,
  withInvoiceNeeds,
} from "../../__tests__/invoice-workflow-fixture";
import {
  createInvoiceWorld,
  type InvoiceWorld,
} from "../../__tests__/invoice-world-fixture";
import { probe } from "../../__tests__/requests-module-fixture";
import {
  inRequestOf,
  type RequestRow,
} from "../../__tests__/transition-world-fixture";
import {
  invoices,
  orders,
  registerOnly,
} from "../../__tests__/waiting-registry-fixture";
import {
  minuteOf,
  seedMany,
  seedRecord,
} from "../../__tests__/waiting-rows-fixture";
import { waitingRecords } from "../waiting-records";

const REMOVED_PERMISSION = "invoices.approve-removed" as PermissionKey;

let world: InvoiceWorld;
let broken: RequestRow;
let logs: LogCapture;

beforeEach(async () => {
  probe.reset();
  world = await createInvoiceWorld();
  broken = await seedRecord(world.anna, {
    amount: "500",
    since: "2027-03-01T10:00:00.000Z",
  });
  await seedRecord(world.anna, {
    amount: "600",
    since: "2027-03-02T10:00:00.000Z",
  });
  await seedRecord(world.anna, {
    amount: "7",
    since: "2027-03-03T10:00:00.000Z",
    status: "open",
  });
  logs = captureLogs();
});

afterEach(() => {
  logs.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function waitingFor(person: OrgContext, limit = 50) {
  return inRequestOf(person, () => waitingRecords(person, { limit }));
}

function fail(): never {
  throw new RangeError("supplier Kowalski has no budget");
}

function register(registration: Parameters<typeof invoices>[0]): void {
  registerOnly({ invoices: [invoices(registration)], requests: [orders()] });
}

describe("a record that cannot be checked or described", () => {
  it.each([
    [
      "refuse throws",
      {
        workflow: withInvoiceApprove({
          refuse: ({ role }) => (role === "500" ? fail() : null),
        }),
      },
      { code: "WORKFLOW_WAITING_RECORD_FAILED", err: "RangeError" },
      "A waiting record is left out, because its check failed",
    ],
    [
      "needs names a permission that is not declared",
      {
        workflow: withInvoiceNeeds(({ role }) => [
          role === "500" ? REMOVED_PERMISSION : DEPARTMENT,
        ]),
      },
      { code: "WORKFLOW_WAITING_RECORD_FAILED", err: "UnknownPermissionError" },
      "A waiting record is left out, because its check failed",
    ],
    [
      "needs throws",
      {
        workflow: withInvoiceNeeds(({ role }) =>
          role === "500" ? fail() : [DEPARTMENT],
        ),
      },
      {
        code: "WORKFLOW_APPROVAL_HIDDEN",
        transition: "approve",
        err: "RangeError",
      },
      "An approval is hidden, because its needs is broken",
    ],
    [
      "describe throws",
      {
        describe: ({ id, role }: { id: string; role: string }) =>
          role === "500"
            ? fail()
            : { label: `FV ${role}`, href: `/invoices/${id}` },
      },
      { code: "WORKFLOW_DESCRIBE_FAILED", err: "RangeError" },
      "A waiting record is left out, because describe failed",
    ],
  ] satisfies [string, Parameters<typeof invoices>[0], object, string][])(
    "is left out and logged once when %s, and the list says that it is not complete",
    async (_name, registration, attributes, message) => {
      register(registration);

      expect(await waitingFor(world.ola)).toMatchObject({
        rows: [{ label: "FV 600" }, { label: "PO 7" }],
        limited: false,
        incomplete: true,
      });
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]).toMatchObject({
        level: "error",
        message,
        attributes: {
          ...attributes,
          workflow: "invoices.invoice",
          recordId: broken.id,
        },
      });
      expect(JSON.stringify(logs.records)).not.toContain("Kowalski");
    },
  );

  it("is reported also when it is in a later block", async () => {
    await seedMany(world.head, 100, (index) => ({
      amount: "800",
      since: minuteOf("2027-02-01", index),
    }));
    register({
      workflow: withInvoiceApprove({
        refuse: ({ role, inviterId }, { userId }) => {
          if (role === "500") {
            fail();
          }
          return inviterId === userId ? "invoices.own-invoice" : null;
        },
      }),
    });

    expect(await waitingFor(world.head)).toMatchObject({
      rows: [{ label: "FV 600" }],
      limited: false,
      incomplete: true,
    });
  });

  it("is reported next to the limit", async () => {
    register({
      describe: ({ id, role }: { id: string; role: string }) =>
        role === "500"
          ? fail()
          : { label: `FV ${role}`, href: `/invoices/${id}` },
    });

    expect(await waitingFor(world.ola, 1)).toMatchObject({
      rows: [{ label: "FV 600" }],
      limited: true,
      incomplete: true,
    });
  });
});

describe("a workflow whose records cannot be asked for", () => {
  it.each([
    ["its where throws", { where: fail }, "RangeError"],
    [
      "its transition has a permission that is not declared",
      { workflow: withInvoiceApprove({ permission: REMOVED_PERMISSION }) },
      "UnknownPermissionError",
    ],
  ] satisfies [string, Parameters<typeof invoices>[0], string][])(
    "is left out and logged once when %s, and the others stay",
    async (_name, registration, err) => {
      register(registration);

      expect(await waitingFor(world.ola)).toMatchObject({
        rows: [{ label: "PO 7" }],
        limited: false,
        incomplete: true,
      });
      expect(logs.records).toHaveLength(1);
      expect(logs.records[0]).toMatchObject({
        level: "error",
        message: "A workflow is left out of the waiting list",
        attributes: {
          code: "WORKFLOW_WAITING_FAILED",
          workflow: "invoices.invoice",
          err,
        },
      });
      expect(JSON.stringify(logs.records)).not.toContain("Kowalski");
    },
  );

  it("leaves an empty list that is not complete when there is no other one", async () => {
    registerOnly({ invoices: [invoices({ where: fail })] });

    expect(await waitingFor(world.ola)).toStrictEqual({
      rows: [],
      limited: false,
      incomplete: true,
    });
  });

  it("is not reported to a person who cannot open its module", async () => {
    registerOnly({
      invoices: [invoices()],
      requests: [orders({ where: fail })],
    });

    expect(await waitingFor(world.head)).toMatchObject({
      rows: [{ label: "FV 500" }, { label: "FV 600" }],
      limited: false,
      incomplete: false,
    });
    expect(logs.records).toEqual([]);
  });
});

describe("a database that fails", () => {
  const original = Client.prototype.query as (...args: unknown[]) => unknown;

  it.each(["invitations", "status_changes"])(
    "while %s is read is an error, and not a list that is not complete",
    async (table) => {
      registerOnly({
        invoices: [invoices()],
        requests: [orders({ where: fail })],
      });
      const query = vi
        .spyOn(Client.prototype, "query")
        .mockImplementation(function (
          this: Client,
          statement: { text: string },
          ...others: unknown[]
        ) {
          const text = statement.text.replaceAll(table, "missing_table");
          return original.call(this, { ...statement, text }, ...others);
        } as never);

      try {
        await expect(waitingFor(world.ola)).rejects.toMatchObject({
          code: "P2021",
        });
      } finally {
        query.mockRestore();
      }
    },
  );
});
