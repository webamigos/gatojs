import {
  hasUnnamedProperty,
  insertBeforeClosing,
  lineStartBefore,
  objectsOpenedBy,
  objectValue,
  propertyNamed,
  replaceRange,
  type SourceObject,
  type SourceProperty,
  stringList,
} from "./source-objects.js";
import {
  editKeepingLineEnds,
  type FileEdit,
  withoutComments,
  withoutText,
} from "./source-text.js";
import {
  arrayProperty,
  fitsPrintWidth,
  stringProperty,
} from "./templates/print-width.js";

const PROPERTY_INDENT = "  ";
const EXPORTED_MODULE = /\bexport\s+default\s+defineModule\s*\(\s*\{/g;
const ANY_MODULE = /\bdefineModule\s*\(\s*\{/g;
const EDITABLE_MODULE = /^export default defineModule\(\{(?= *\n)/gm;
const MODULE_END = /^\}(?: as const)?\)(?: as const)?;/;
const MODULE_FORM =
  "write the module as export default defineModule({ … }) with one property on each line, then run the command again, or ";
const COMMA_ENDING_LINE = /^\s*,[ \t]*(?:\/\/[^\n]*)?\n/;

function readModule(source: string): SourceObject | null {
  const [exported] = objectsOpenedBy(source, EXPORTED_MODULE);
  if (exported !== undefined) {
    return exported;
  }
  const modules = objectsOpenedBy(source, ANY_MODULE);
  return modules.length === 1 ? modules[0] : null;
}

function moduleProperty(
  source: string,
  name: string,
): SourceProperty | undefined {
  const module = readModule(source);
  return module === null ? undefined : propertyNamed(module, name);
}

export function readRoutePrefixes(source: string): string[] | null {
  const property = moduleProperty(source, "routePrefixes");
  const list = property === undefined ? null : stringList(source, property);
  return list?.items.map(({ value }) => value) ?? null;
}

function withArrayItem(
  source: string,
  property: SourceProperty,
  item: string,
): string | null {
  const list = stringList(source, property);
  if (list === null) {
    return null;
  }
  const { items, closing } = list;
  if (items.some(({ value }) => value === item)) {
    return source;
  }
  const { start, end, label } = property;
  const lineStart = lineStartBefore(source, start, PROPERTY_INDENT);
  if (
    lineStart === null ||
    closing + 1 !== end ||
    withoutComments(source).slice(start, end) !== source.slice(start, end)
  ) {
    return null;
  }
  const texts = [...items.map(({ text }) => text), JSON.stringify(item)];
  return replaceRange(
    source,
    { start: lineStart, end },
    arrayProperty(label, texts, PROPERTY_INDENT).slice(0, -",".length),
  );
}

export function commandKeyProblem(key: string): string {
  return `add "${key}" to its commands array by hand`;
}

export function addCommandKey(source: string, key: string): FileEdit {
  return editKeepingLineEnds(source, (unixSource) => {
    const commands = moduleProperty(unixSource, "commands");
    const next =
      commands === undefined ? null : withArrayItem(unixSource, commands, key);
    return next === null ? { problem: commandKeyProblem(key) } : { next };
  });
}

export function declaredPermissions(source: string): string[] | null {
  const property = moduleProperty(source, "permissions");
  if (property === undefined) {
    return [];
  }
  const permissions = objectValue(source, property);
  return permissions?.properties.flatMap(({ name }) => name ?? []) ?? null;
}

export type PermissionEntries = Readonly<
  Record<string, { defaultRoles: readonly string[]; labelKey: string }>
>;

function readEditableModule(source: string): SourceObject | null {
  const [module] = objectsOpenedBy(source, EDITABLE_MODULE);
  return module !== undefined &&
    lineStartBefore(source, module.closing, "") !== null &&
    MODULE_END.test(withoutText(source).slice(module.closing))
    ? module
    : null;
}

function editModuleObject(
  source: string,
  problem: string,
  edit: (unixSource: string, module: SourceObject) => string | null,
): FileEdit {
  return editKeepingLineEnds(source, (unixSource) => {
    const module = readEditableModule(unixSource);
    if (module === null) {
      return { problem: `${MODULE_FORM}${problem}` };
    }
    const next = edit(unixSource, module);
    return next === null ? { problem } : { next };
  });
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
  source: string,
  module: SourceObject,
  permissions: PermissionEntries,
): string | null {
  const property = propertyNamed(module, "permissions");
  if (property === undefined) {
    return hasUnnamedProperty(module)
      ? null
      : insertBeforeClosing(
          source,
          module,
          "",
          `  permissions: {\n${entriesText(permissions)}  },\n`,
        );
  }
  const existing = objectValue(source, property);
  if (existing === null || hasUnnamedProperty(existing)) {
    return null;
  }
  const missing = Object.fromEntries(
    Object.entries(permissions).filter(
      ([key]) => propertyNamed(existing, key) === undefined,
    ),
  );
  const entries = entriesText(missing);
  if (entries === "") {
    return source;
  }
  if (lineStartBefore(source, property.start, PROPERTY_INDENT) === null) {
    return null;
  }
  const { opening, closing } = existing;
  return closing === opening + 1
    ? replaceRange(
        source,
        { start: closing, end: closing },
        `\n${entries}${PROPERTY_INDENT}`,
      )
    : insertBeforeClosing(source, existing, PROPERTY_INDENT, entries);
}

export function addPermissions(
  source: string,
  permissions: PermissionEntries,
): FileEdit {
  return editModuleObject(
    source,
    `add these lines to its permissions by hand:\n${entriesText(permissions).trimEnd()}`,
    (unixSource, module) => withPermissions(unixSource, module, permissions),
  );
}

export type ExistingPermission = { key: string; roles: string[] | null };

function defaultRoles(
  source: string,
  permission: SourceProperty,
): string[] | null {
  const entry = objectValue(source, permission);
  const property =
    entry === null ? undefined : propertyNamed(entry, "defaultRoles");
  const roles = property === undefined ? null : stringList(source, property);
  return roles?.items.map(({ value }) => value) ?? null;
}

export function existingPermissions(
  source: string,
  keys: readonly string[],
): ExistingPermission[] {
  const property = moduleProperty(source, "permissions");
  const permissions =
    property === undefined ? null : objectValue(source, property);
  if (permissions === null) {
    return [];
  }
  return keys.flatMap((key) => {
    const permission = propertyNamed(permissions, key);
    return permission === undefined
      ? []
      : [{ key, roles: defaultRoles(source, permission) }];
  });
}

function withRequirement(
  source: string,
  module: SourceObject,
  required: string,
): string | null {
  const requires = propertyNamed(module, "requires");
  if (requires !== undefined) {
    return withArrayItem(source, requires, required);
  }
  const key = propertyNamed(module, "key");
  if (
    key === undefined ||
    hasUnnamedProperty(module) ||
    lineStartBefore(source, key.start, PROPERTY_INDENT) === null
  ) {
    return null;
  }
  const restOfLine = COMMA_ENDING_LINE.exec(source.slice(key.end));
  if (restOfLine === null) {
    return null;
  }
  const at = key.end + restOfLine[0].length;
  return replaceRange(
    source,
    { start: at, end: at },
    `${arrayProperty("requires", [JSON.stringify(required)])}\n`,
  );
}

export function addRequirement(source: string, module: string): FileEdit {
  return editModuleObject(
    source,
    `add ${JSON.stringify(module)} to its requires array by hand`,
    (unixSource, object) => withRequirement(unixSource, object, module),
  );
}
