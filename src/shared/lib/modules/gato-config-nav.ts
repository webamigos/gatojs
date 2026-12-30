import type { PerLocale } from "@/i18n/per-locale";
import type { ModuleDef } from "./define-module";
import type { GatoConfig } from "./gato-config";

export interface GatoNavGroup {
  label: PerLocale<string>;
  icon: string;
  order: number;
  items: readonly string[];
}

const GROUP_ID = /^[a-z0-9-]+$/;

function labelProblems(
  path: string,
  label: Partial<Record<string, string>>,
  requiredLocales: readonly string[],
): string[] {
  return requiredLocales
    .filter((locale) => {
      const text = Object.hasOwn(label, locale) ? label[locale] : undefined;
      return text === undefined || text.trim() === "";
    })
    .map((locale) => `${path}.label: missing text for ${locale}`);
}

function itemProblem(
  id: string,
  group: string,
  knownIds: ReadonlySet<string | undefined>,
  groupOfItem: Map<string, string>,
): string | undefined {
  if (!knownIds.has(id)) {
    return `unknown nav id: ${id}`;
  }
  const earlierGroup = groupOfItem.get(id);
  if (earlierGroup === undefined) {
    groupOfItem.set(id, group);
    return undefined;
  }
  return earlierGroup === group
    ? `${id} is listed twice`
    : `${id} is already in the group ${earlierGroup}`;
}

function itemsProblems(
  group: string,
  items: readonly string[],
  knownIds: ReadonlySet<string | undefined>,
  groupOfItem: Map<string, string>,
): string[] {
  if (items.length === 0) {
    return ["must have at least one nav id"];
  }
  const problems = items
    .map((id) => itemProblem(id, group, knownIds, groupOfItem))
    .filter((problem) => problem !== undefined);
  return [...new Set(problems)];
}

export function navGroupProblems(
  modules: readonly ModuleDef[],
  config: GatoConfig,
  requiredLocales: (label: PerLocale<string>) => readonly string[],
): string[] {
  const knownIds = new Set(
    modules.flatMap((moduleDef) => moduleDef.nav.map((item) => item.id)),
  );
  const groupOfItem = new Map<string, string>();
  return Object.entries(config.navGroups ?? {}).flatMap(([id, group]) => {
    const path = `navGroups.${id}`;
    return [
      ...(GROUP_ID.test(id)
        ? []
        : [`${path}: use lower-case letters, digits and dashes`]),
      ...labelProblems(path, group.label, requiredLocales(group.label)),
      ...(Number.isFinite(group.order)
        ? []
        : [`${path}.order: must be a number`]),
      ...itemsProblems(id, group.items, knownIds, groupOfItem).map(
        (problem) => `${path}.items: ${problem}`,
      ),
    ];
  });
}
