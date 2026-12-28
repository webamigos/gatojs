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
  type SourceView,
  viewSource,
} from "./source-text.js";
import {
  arrayProperty,
  fitsPrintWidth,
  stringProperty,
} from "./templates/print-width.js";

const PROPERTY_INDENT = "  ";
const DEFINE_CALL = String.raw`defineModule\s*(?:<[^()]*>\s*)?\(\s*`;
const EXPORTED_OBJECT = new RegExp(
  String.raw`\bexport\s+default\s+(?:${DEFINE_CALL})?\{`,
  "g",
);
const EXPORTED_NAME = new RegExp(
  String.raw`\bexport\s+default\s+(?:${DEFINE_CALL})?([\w$]+)`,
);
const DEFINED_OBJECT = new RegExp(String.raw`\b${DEFINE_CALL}\{`, "g");
const EDITABLE_MODULE = /^export default defineModule\(\{(?= *\n)/gm;
const MODULE_END = /^\}(?: as const)?\)(?: as const)?;/;
const MODULE_FORM =
  "write the module as export default defineModule({ … }) with one property on each line, then run the command again, or ";
const COMMA_ENDING_LINE = /^\s*,[ \t]*(?:\/\/[^\n]*)?\n/;

function onlyOne(objects: readonly SourceObject[]): SourceObject | null {
  return objects.length === 1 ? objects[0] : null;
}

function objectOfConstant(view: SourceView, name: string): SourceObject | null {
  const declaration = new RegExp(
    String.raw`^(?:export\s+)?const\s+${name.replaceAll("$", String.raw`\$`)}\s*(?::[^=;]*)?=\s*(?:${DEFINE_CALL})?\{`,
    "gm",
  );
  return onlyOne(objectsOpenedBy(view, declaration));
}

function readModule(view: SourceView): SourceObject | null {
  const [exported] = objectsOpenedBy(view, EXPORTED_OBJECT);
  if (exported !== undefined) {
    return exported;
  }
  const name = EXPORTED_NAME.exec(view.code)?.[1];
  const named = name === undefined ? null : objectOfConstant(view, name);
  return named ?? onlyOne(objectsOpenedBy(view, DEFINED_OBJECT));
}

export function readRoutePrefixes(source: string): string[] | null {
  const view = viewSource(source);
  const module = readModule(view);
  const property =
    module === null ? undefined : propertyNamed(module, "routePrefixes");
  const list = property === undefined ? null : stringList(view, property);
  return list?.items.map(({ value }) => value) ?? null;
}

function withArrayItem(
  view: SourceView,
  property: SourceProperty,
  item: string,
): string | null {
  const { source } = view;
  const list = stringList(view, property);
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
    view.withoutComments.slice(start, end) !== source.slice(start, end)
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
    const view = viewSource(unixSource);
    const problem = commandKeyProblem(key);
    const module = readModule(view);
    if (module === null) {
      return { problem: `${MODULE_FORM}${problem}` };
    }
    const commands = propertyNamed(module, "commands");
    const next =
      commands === undefined ? null : withArrayItem(view, commands, key);
    return next === null ? { problem } : { next };
  });
}

export function declaredPermissions(source: string): string[] | null {
  const view = viewSource(source);
  const module = readModule(view);
  if (module === null) {
    return null;
  }
  const property = propertyNamed(module, "permissions");
  if (property === undefined) {
    return [];
  }
  const permissions = objectValue(view, property);
  return permissions?.properties.flatMap(({ name }) => name ?? []) ?? null;
}

export type PermissionEntries = Readonly<
  Record<string, { defaultRoles: readonly string[]; labelKey: string }>
>;

function readEditableModule(view: SourceView): SourceObject | null {
  const [module] = objectsOpenedBy(view, EDITABLE_MODULE);
  return module !== undefined &&
    lineStartBefore(view.source, module.closing, "") !== null &&
    MODULE_END.test(view.code.slice(module.closing))
    ? module
    : null;
}

function editModuleObject(
  source: string,
  problem: string,
  edit: (view: SourceView, module: SourceObject) => string | null,
): FileEdit {
  return editKeepingLineEnds(source, (unixSource) => {
    const view = viewSource(unixSource);
    const module = readEditableModule(view);
    if (module === null) {
      return { problem: `${MODULE_FORM}${problem}` };
    }
    const next = edit(view, module);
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
  view: SourceView,
  module: SourceObject,
  permissions: PermissionEntries,
): string | null {
  const { source } = view;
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
  const existing = objectValue(view, property);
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
    (view, module) => withPermissions(view, module, permissions),
  );
}

export type ExistingPermission = { key: string; roles: string[] | null };

function defaultRoles(
  view: SourceView,
  permission: SourceProperty,
): string[] | null {
  const entry = objectValue(view, permission);
  const property =
    entry === null ? undefined : propertyNamed(entry, "defaultRoles");
  const roles = property === undefined ? null : stringList(view, property);
  return roles?.items.map(({ value }) => value) ?? null;
}

export function existingPermissions(
  source: string,
  keys: readonly string[],
): ExistingPermission[] {
  const view = viewSource(source);
  const module = readModule(view);
  const property =
    module === null ? undefined : propertyNamed(module, "permissions");
  const permissions =
    property === undefined ? null : objectValue(view, property);
  if (permissions === null) {
    return [];
  }
  return keys.flatMap((key) => {
    const permission = propertyNamed(permissions, key);
    return permission === undefined
      ? []
      : [{ key, roles: defaultRoles(view, permission) }];
  });
}

function withRequirement(
  view: SourceView,
  module: SourceObject,
  required: string,
): string | null {
  const { source } = view;
  const requires = propertyNamed(module, "requires");
  if (requires !== undefined) {
    return withArrayItem(view, requires, required);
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
    (view, object) => withRequirement(view, object, module),
  );
}
