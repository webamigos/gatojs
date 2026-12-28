import type { ExistingPermission, PermissionEntries } from "../module-file.js";
import { camelCase, displayName } from "../names.js";
import { WORKFLOWS_END, WORKFLOWS_START } from "../workflows-file.js";
import { commandFunction, commandProperties } from "./command.js";
import { importLine, type NamedImport } from "./contracts.js";
import {
  definedConstant,
  firstFitting,
  fitsPrintWidth,
  stringProperty,
} from "./print-width.js";

const REGISTER_PATH = "@/features/workflows/register";
const RESULT_TYPE = "OperationResult<StatusTransition>";

export type WorkflowNames = {
  feature: string;
  name: string;
  constant: string;
  command: string;
  event: string;
  submitPermission: string;
  decidePermission: string;
  labelKey: string;
};

export function workflowNames(feature: string, name: string): WorkflowNames {
  return {
    feature,
    name,
    constant: `${camelCase(name)}Workflow`,
    command: `transition-${name}`,
    event: `${feature}.${name}-transitioned`,
    submitPermission: `${feature}.submit-${name}`,
    decidePermission: `${feature}.decide-${name}`,
    // WHY: the prefix keeps a workflow named "errors" or "title" away from texts the feature has.
    labelKey: `workflow-${name}`,
  };
}

export function workflowPermissions(names: WorkflowNames): PermissionEntries {
  const { name, submitPermission, decidePermission } = names;
  return {
    [submitPermission]: {
      defaultRoles: ["owner", "admin", "member"],
      labelKey: `permission-submit-${name}`,
    },
    [decidePermission]: {
      defaultRoles: ["owner", "admin"],
      labelKey: `permission-decide-${name}`,
    },
  };
}

function permissionTexts(name: string): { submit: string; decide: string } {
  const words = name.replaceAll("-", " ");
  return {
    submit: `Submit or withdraw: ${words}`,
    decide: `Approve or reject: ${words}`,
  };
}

export function workflowMessages({
  name,
  command,
  labelKey,
}: WorkflowNames): Record<string, string | Record<string, string>> {
  const { submit, decide } = permissionTexts(name);
  return {
    [labelKey]: displayName(name),
    "status-draft": "Draft",
    "status-submitted": "Submitted",
    "status-approved": "Approved",
    "status-rejected": "Rejected",
    "transition-submit": "Submit",
    "transition-approve": "Approve",
    "transition-reject": "Reject",
    "transition-withdraw": "Withdraw",
    [`permission-submit-${name}`]: submit,
    [`permission-decide-${name}`]: decide,
    errors: { [`${command}-failed`]: "Could not change the status" },
  };
}

function withDefaultRoles(
  description: string,
  roles: readonly string[] | null,
): string {
  return roles === null || roles.length === 0
    ? description
    : `${description} (default: ${roles.join(", ")})`;
}

export function workflowCatalog(
  names: WorkflowNames,
  existing: readonly ExistingPermission[],
): {
  feature: string;
  commands: Record<string, string>;
  events: Record<string, string>;
  permissions: Record<string, string>;
} {
  const { feature, name, command, event } = names;
  const words = name.replaceAll("-", " ");
  const { submit, decide } = permissionTexts(name);
  const entries = workflowPermissions(names);
  const described = (key: string, description: string) => {
    const kept = existing.find((permission) => permission.key === key);
    return withDefaultRoles(
      description,
      kept === undefined ? entries[key].defaultRoles : kept.roles,
    );
  };
  return {
    feature,
    commands: { [`${feature}.${command}`]: `Change the status: ${words}` },
    events: { [event]: `The status changed: ${words}` },
    permissions: {
      [names.submitPermission]: described(names.submitPermission, submit),
      [names.decidePermission]: described(names.decidePermission, decide),
    },
  };
}

function definitionBody(
  names: WorkflowNames,
  model: string,
  indent: string,
): string {
  const permission = (value: string) =>
    stringProperty("permission", JSON.stringify(value), `${indent}    `);
  const submit = permission(names.submitPermission);
  const decide = permission(names.decidePermission);
  return `${indent}key: "${names.feature}.${names.name}",
${indent}model: "${model}",
${indent}field: "status",
${indent}since: "statusSince",
${indent}initial: "draft",
${indent}statuses: {
${indent}  draft: { labelKey: "status-draft", badge: "secondary" },
${indent}  submitted: { labelKey: "status-submitted", badge: "info" },
${indent}  approved: { labelKey: "status-approved", badge: "success" },
${indent}  rejected: { labelKey: "status-rejected", badge: "destructive" },
${indent}},
${indent}transitions: {
${indent}  submit: {
${indent}    from: ["draft", "rejected"],
${indent}    to: "submitted",
${submit}
${indent}    labelKey: "transition-submit",
${indent}  },
${indent}  approve: {
${indent}    from: ["submitted"],
${indent}    to: "approved",
${decide}
${indent}    labelKey: "transition-approve",
${indent}    decision: true,
${indent}  },
${indent}  reject: {
${indent}    from: ["submitted"],
${indent}    to: "rejected",
${decide}
${indent}    labelKey: "transition-reject",
${indent}    decision: true,
${indent}    reason: "required",
${indent}    destructive: true,
${indent}  },
${indent}  withdraw: {
${indent}    from: ["submitted"],
${indent}    to: "draft",
${submit}
${indent}    labelKey: "transition-withdraw",
${indent}  },
${indent}},`;
}

export function definitionTemplate(
  names: WorkflowNames,
  model: string,
): string {
  return `import { defineWorkflow } from "@/features/workflows/define-workflow";

${definedConstant(
  `export const ${names.constant}`,
  "defineWorkflow",
  (indent) => definitionBody(names, model, indent),
)}
`;
}

function emitCall(event: string, indent: string): string {
  const name = JSON.stringify(event);
  return firstFitting(
    [
      `${indent}emit(${name}, change, { tx }),`,
      `${indent}emit(${name}, change, {\n${indent}  tx,\n${indent}}),`,
    ],
    `${indent}emit(\n${indent}  ${name},\n${indent}  change,\n${indent}  { tx },\n${indent}),`,
  );
}

function runProperty(
  { constant, event }: WorkflowNames,
  indent: string,
): string {
  const head = `${indent}  runTransition(${constant}, context, input, (tx, change) =>`;
  const call = fitsPrintWidth(head)
    ? `${head}\n${emitCall(event, `${indent}    `)}`
    : `${indent}  runTransition(
${indent}    ${constant},
${indent}    context,
${indent}    input,
${indent}    (tx, change) =>
${emitCall(event, `${indent}      `)}`;
  return `${indent}run: (input, context, emit) =>\n${call}\n${indent}  ),`;
}

export function transitionCommandTemplate(names: WorkflowNames): string {
  const { feature, name, constant, command, event } = names;
  return `"use server";

import { runTransition } from "@/features/workflows/api";
import {
  transitionInputSchema,
  type StatusTransition,
} from "@/features/workflows/contracts/transition.schemas";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { ${constant} } from "../../${name}-workflow";

${definedConstant(
  `const ${camelCase(command)}`,
  "defineCommand",
  (indent) => `${commandProperties(
    {
      feature,
      name: command,
      permission: null,
      schema: "transitionInputSchema",
      deniedCode: "core.denied",
      invalidInputCode: "core.invalid-input",
      event,
    },
    indent,
  )}
${runProperty(names, indent)}`,
)}

${commandFunction(command, RESULT_TYPE)}
`;
}

export function registrationImports({
  name,
  constant,
}: WorkflowNames): NamedImport[] {
  return [
    { name: "registered", from: REGISTER_PATH },
    { name: constant, from: `./${name}-workflow` },
  ];
}

export function registrationEntry(names: WorkflowNames, href: string): string {
  const link = `href: ${JSON.stringify(href)}`;
  const describe = "    describe: ({ id }) => (";
  return `  registered({
    workflow: ${names.constant},
    labelKey: "${names.labelKey}",
${stringProperty("event", JSON.stringify(names.event), "    ")}
${firstFitting(
  [`${describe}{ label: id, ${link} }),`],
  `${describe}{\n      label: id,\n      ${link},\n    }),`,
)}
  }),
`;
}

export function registrationsTemplate(
  { name, constant }: WorkflowNames,
  entry: string,
): string {
  return `import { defineWorkflows, registered } from "${REGISTER_PATH}";
${importLine({ name: constant, from: `./${name}-workflow` })}

${WORKFLOWS_START}
${entry}${WORKFLOWS_END}
`;
}

function noMissingTexts(constant: string): string {
  const call = `missingWorkflowMessages(${constant}, texts)`;
  return firstFitting(
    [
      `    expect(${call}).toEqual([]);`,
      `    expect(${call}).toEqual(\n      [],\n    );`,
      `    expect(\n      ${call},\n    ).toEqual([]);`,
    ],
    `    expect(
      missingWorkflowMessages(
        ${constant},
        texts,
      ),
    ).toEqual([]);`,
  );
}

export function wiringTestTemplate({ name, constant }: WorkflowNames): string {
  return `import { expect, it } from "vitest";
import { missingWorkflowMessages } from "@/features/workflows/testing";
import { ${constant} } from "../${name}-workflow";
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
${noMissingTexts(constant)}
    expect(missingWorkflowMessages(otherLabels, texts)).toEqual([]);
  },
);
`;
}
