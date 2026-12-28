import { withoutText } from "./source-text.js";
import {
  arrayProperty,
  fitsPrintWidth,
  stringProperty,
} from "./templates/print-width.js";

const ROUTE_PREFIXES_ARRAY = /^[ \t]*routePrefixes:[ \t]*\[([^\]]*)\]/m;
const STRING_LITERAL = /^"([^"\\]*)"$/;

export function readRoutePrefixes(source: string): string[] | null {
  const match = ROUTE_PREFIXES_ARRAY.exec(source);
  if (match === null) {
    return null;
  }
  const items = match[1]
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  const prefixes: string[] = [];
  for (const item of items) {
    const literal = STRING_LITERAL.exec(item);
    if (literal === null) {
      return null;
    }
    prefixes.push(literal[1]);
  }
  return prefixes;
}

const COMMANDS_ARRAY = /^ {2}commands: \[([^\]]*)\],$/m;
const PERMISSIONS_START = /^ {2}permissions: (.*)$/m;
const PERMISSIONS_END = "  },";
const PERMISSION_KEY = /^ {4}"([^"]+)":/;

function arrayItems(list: string | undefined): string[] | null {
  const items = list
    ?.split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return items?.every((item) => STRING_LITERAL.test(item)) ? items : null;
}

export function commandKeyProblem(key: string): string {
  return `add "${key}" to its commands array by hand`;
}

export function addCommandKey(
  source: string,
  key: string,
): { next: string } | { problem: string } {
  const refusal = { problem: commandKeyProblem(key) };
  const match = COMMANDS_ARRAY.exec(source);
  if (match === null) {
    return refusal;
  }
  const items = arrayItems(match[1]);
  if (items === null) {
    return refusal;
  }
  const quoted = JSON.stringify(key);
  if (items.includes(quoted)) {
    return { next: source };
  }
  return {
    next: source.replace(
      match[0],
      arrayProperty("commands", [...items, quoted]),
    ),
  };
}

export function declaredPermissions(source: string): string[] | null {
  const start = PERMISSIONS_START.exec(source);
  if (start === null) {
    return [];
  }
  if (start[1] !== "{") {
    return null;
  }
  const lines = source.slice(start.index + start[0].length).split("\n");
  const body = lines.slice(0, lines.indexOf(PERMISSIONS_END));
  return body.flatMap((line) => {
    const key = PERMISSION_KEY.exec(line);
    return key === null ? [] : [key[1]];
  });
}

export type PermissionEntries = Readonly<
  Record<string, { defaultRoles: readonly string[]; labelKey: string }>
>;

const MODULE_START = "\nexport default defineModule({\n";
const MODULE_END = "\n});";
const KEY_PROPERTY = /^ {2}key: "[^"\\\n]*",\n/m;
const REQUIRES_PROPERTY = /^ {2}requires\b/m;
const REQUIRES_ARRAY = /^ {2}requires: \[([^\]]*)\],$/m;
const PERMISSIONS_PROPERTY = /^ {2}permissions\b/m;
const PERMISSIONS_BLOCK = /^ {2}permissions: \{\n([\s\S]*?)^ {2}\},$/m;
const EMPTY_PERMISSIONS = /^ {2}permissions: \{\},$/m;
const COMPUTED_ENTRY = /^ {4}(?:\.\.\.|\[)/m;

type ModuleBody = { before: string; body: string; after: string };

function moduleBody(source: string): ModuleBody | null {
  const code = withoutText(source);
  const start = `\n${code}`.indexOf(MODULE_START);
  if (start === -1) {
    return null;
  }
  const bodyStart = start + MODULE_START.length - 1;
  const end = code.indexOf(MODULE_END, bodyStart);
  return end === -1
    ? null
    : {
        before: source.slice(0, bodyStart),
        body: source.slice(bodyStart, end + 1),
        after: source.slice(end + 1),
      };
}

function editBody(
  source: string,
  edit: (body: string) => string | null,
): string | null {
  const parts = moduleBody(source);
  const next = parts === null ? null : edit(parts.body);
  return parts === null || next === null
    ? null
    : `${parts.before}${next}${parts.after}`;
}

function permissionEntry(
  key: string,
  { defaultRoles, labelKey }: PermissionEntries[string],
): string {
  const roles = defaultRoles.map((role) => JSON.stringify(role)).join(", ");
  const name = `    ${JSON.stringify(key)}:`;
  const [head, indent] = fitsPrintWidth(`${name} {`)
    ? [`${name} {`, "    "]
    : [`${name}\n      {`, "      "];
  return `${head}
${indent}  defaultRoles: [${roles}],
${stringProperty("labelKey", JSON.stringify(labelKey), `${indent}  `)}
${indent}},
`;
}

function entriesText(permissions: PermissionEntries): string {
  return Object.entries(permissions)
    .map(([key, entry]) => permissionEntry(key, entry))
    .join("");
}

function withPermissions(
  body: string,
  permissions: PermissionEntries,
): string | null {
  const block = (entries: string) => `  permissions: {\n${entries}  },`;
  if (EMPTY_PERMISSIONS.test(body)) {
    return body.replace(EMPTY_PERMISSIONS, () =>
      block(entriesText(permissions)),
    );
  }
  if (!PERMISSIONS_PROPERTY.test(body)) {
    return body.endsWith(",\n")
      ? `${body}${block(entriesText(permissions))}\n`
      : null;
  }
  const existing = PERMISSIONS_BLOCK.exec(body)?.[1];
  if (
    existing === undefined ||
    !existing.endsWith(",\n") ||
    COMPUTED_ENTRY.test(existing)
  ) {
    return null;
  }
  const declared = existing
    .split("\n")
    .flatMap((line) => PERMISSION_KEY.exec(line)?.[1] ?? []);
  const missing = Object.fromEntries(
    Object.entries(permissions).filter(([key]) => !declared.includes(key)),
  );
  return body.replace(PERMISSIONS_BLOCK, () =>
    block(`${existing}${entriesText(missing)}`),
  );
}

export function addPermissions(
  source: string,
  permissions: PermissionEntries,
): { next: string } | { problem: string } {
  const next = editBody(source, (body) => withPermissions(body, permissions));
  return next === null
    ? {
        problem: `add these lines to its permissions by hand:\n${entriesText(permissions).trimEnd()}`,
      }
    : { next };
}

function withRequirement(body: string, module: string): string | null {
  const quoted = JSON.stringify(module);
  if (!REQUIRES_PROPERTY.test(body)) {
    return KEY_PROPERTY.test(body)
      ? body.replace(
          KEY_PROPERTY,
          (key) => `${key}${arrayProperty("requires", [quoted])}\n`,
        )
      : null;
  }
  const items = arrayItems(REQUIRES_ARRAY.exec(body)?.[1]);
  if (items === null) {
    return null;
  }
  return items.includes(quoted)
    ? body
    : body.replace(REQUIRES_ARRAY, () =>
        arrayProperty("requires", [...items, quoted]),
      );
}

export function addRequirement(
  source: string,
  module: string,
): { next: string } | { problem: string } {
  const next = editBody(source, (body) => withRequirement(body, module));
  return next === null
    ? {
        problem: `add ${JSON.stringify(module)} to its requires array by hand`,
      }
    : { next };
}
