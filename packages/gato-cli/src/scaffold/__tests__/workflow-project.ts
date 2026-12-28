import { makeTempDir } from "../../__tests__/helpers.js";
import { FIXTURE_STATE, writeProjectFile } from "./fixture-project.js";

export const INVOICE_BLOCK = `model Invoice {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("invoices")
}
`;

export const INVOICE_WITH_STATUS_BLOCK = `model Invoice {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz
  status         String   @default("draft")
  statusSince    DateTime @default(now()) @map("status_since") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@index([organizationId, status, statusSince])
  @@map("invoices")
}
`;

export function withWindowsLineEnds(source: string): string {
  return source.replaceAll("\n", "\r\n");
}

export const CREDIT_NOTE_BLOCK = `model CreditNote {
  id             String   @id @default(uuid(7)) @db.Uuid
  organizationId String   @map("organization_id") @db.Uuid
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz
  updatedAt      DateTime @updatedAt @map("updated_at") @db.Timestamptz

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  @@index([organizationId])
  @@map("credit_notes")
}
`;

export const INVOICES_MODULE = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  nav: [
    {
      id: "invoices.home",
      href: "/invoices",
      labelKey: "nav",
      icon: "box",
      order: 100,
    },
  ],
  routePrefixes: ["/invoices"],
  commands: [],
});
`;

export const INVOICES_MODULE_WITH_WORKFLOW = `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "invoices",
  requires: ["workflows"],
  nav: [
    {
      id: "invoices.home",
      href: "/invoices",
      labelKey: "nav",
      icon: "box",
      order: 100,
    },
  ],
  routePrefixes: ["/invoices"],
  commands: ["invoices.transition-invoice"],
  permissions: {
    "invoices.submit-invoice": {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: "permission-submit-invoice",
    },
    "invoices.decide-invoice": {
      defaultRoles: ["owner", "admin"],
      labelKey: "permission-decide-invoice",
    },
  },
});
`;

export const INVOICES_EVENTS = `import { statusTransitionEvent } from "@/features/workflows/contracts/transition.schemas";
import { defineEvents } from "@/shared/lib/events/define-events";

export const events = defineEvents({
  "invoices.invoice-transitioned": statusTransitionEvent,
});
`;

export const TRANSITION_INVOICE_COMMAND = `"use server";

import { runTransition } from "@/features/workflows/api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "@/features/workflows/contracts/transition.schemas";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { invoiceWorkflow } from "../../invoice-workflow";

const transitionInvoice = defineCommand({
  key: "invoices.transition-invoice",
  module: "invoices",
  access: "module",
  input: transitionInputSchema,
  failureCode: "invoices.transition-invoice-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["invoices.invoice-transitioned"],
  run: (input, context, emit) =>
    runTransition(invoiceWorkflow, context, input, (tx, change) =>
      emit("invoices.invoice-transitioned", change, { tx }),
    ),
});

export async function transitionInvoiceCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<StatusTransition>> {
  return runCommand(transitionInvoice, input, confirmation);
}
`;

export type WorkflowProjectOptions = {
  feature?: string;
  locales?: string[];
  withWorkflows?: boolean;
  prisma?: string | null;
  files?: Record<string, string>;
};

function installed(name: string) {
  return {
    version: "0.3.0",
    manifest: {
      name,
      version: "0.3.0",
      description: name,
      files: [`src/features/${name}/**`],
    },
    files: {},
  };
}

export async function makeWorkflowProject(
  options: WorkflowProjectOptions = {},
): Promise<string> {
  const {
    feature = "invoices",
    locales = ["en"],
    withWorkflows = true,
    prisma = INVOICE_BLOCK,
    files = {},
  } = options;
  const dir = await makeTempDir("gato-workflow-");
  const schema = `prisma/schema/${feature}.prisma`;
  const state = {
    ...FIXTURE_STATE,
    locales,
    defaultLocale: locales[0],
    modules: {
      ...FIXTURE_STATE.modules,
      ...(withWorkflows ? { workflows: installed("workflows") } : {}),
    },
    projectModules: {
      [feature]: {
        manifest: {
          name: feature,
          version: "0.1.0",
          description: "Invoices",
          requires: [],
          files: [`src/features/${feature}/**`, schema],
          schemaRelations: [],
        },
      },
    },
  };
  const featureDir = `src/features/${feature}`;
  const project: Record<string, string> = {
    ".gato/state.json": `${JSON.stringify(state, null, 2)}\n`,
    [`${featureDir}/module.ts`]: INVOICES_MODULE.replaceAll(
      "invoices",
      feature,
    ),
    [`${featureDir}/extension-points.json`]:
      '{\n  "stability": "experimental",\n  "description": "Invoices"\n}\n',
    ...Object.fromEntries(
      locales.map((locale) => [
        `${featureDir}/i18n/${locale}.json`,
        '{\n  "nav": "Invoices",\n  "title": "Invoices"\n}\n',
      ]),
    ),
    ...(prisma === null ? {} : { [schema]: prisma }),
    ...files,
  };
  for (const [path, content] of Object.entries(project)) {
    await writeProjectFile(dir, path, content);
  }
  return dir;
}

export const INVOICE_DEFINITION = `import { defineWorkflow } from "@/features/workflows/define-workflow";

export const invoiceWorkflow = defineWorkflow({
  key: "invoices.invoice",
  model: "Invoice",
  field: "status",
  since: "statusSince",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
    approved: { labelKey: "status-approved", badge: "success" },
    rejected: { labelKey: "status-rejected", badge: "destructive" },
  },
  transitions: {
    submit: {
      from: ["draft", "rejected"],
      to: "submitted",
      permission: "invoices.submit-invoice",
      labelKey: "transition-submit",
    },
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: "invoices.decide-invoice",
      labelKey: "transition-approve",
      decision: true,
    },
    reject: {
      from: ["submitted"],
      to: "rejected",
      permission: "invoices.decide-invoice",
      labelKey: "transition-reject",
      decision: true,
      reason: "required",
      destructive: true,
    },
    withdraw: {
      from: ["submitted"],
      to: "draft",
      permission: "invoices.submit-invoice",
      labelKey: "transition-withdraw",
    },
  },
});
`;

export const INVOICE_REGISTRATIONS = `import { defineWorkflows, registered } from "@/features/workflows/register";
import { invoiceWorkflow } from "./invoice-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: invoiceWorkflow,
    labelKey: "workflow-invoice",
    event: "invoices.invoice-transitioned",
    describe: ({ id }) => ({ label: id, href: "/invoices" }),
  }),
]);
`;

export const INVOICE_WIRING_TEST = `import { expect, it } from "vitest";
import { missingWorkflowMessages } from "@/features/workflows/testing";
import { invoiceWorkflow } from "../invoice-workflow";
import featureModule from "../module";
import { workflows } from "../workflows";

const otherLabels = {
  statuses: featureModule.permissions,
  transitions: Object.fromEntries(
    workflows.map(({ workflow, labelKey }) => [workflow.key, { labelKey }]),
  ),
};
const messages = import.meta.glob<Record<string, unknown>>("../i18n/*.json", {
  eager: true,
  import: "default",
});

it.each(Object.entries(messages))(
  "%s has a text for every status, transition, permission and kind of record",
  (_file, texts) => {
    expect(missingWorkflowMessages(invoiceWorkflow, texts)).toEqual([]);
    expect(missingWorkflowMessages(otherLabels, texts)).toEqual([]);
  },
);
`;
