import { isDeclarable, topLevelNames } from "../identifiers.js";
import { camelCase } from "../names.js";
import type { CommandKindName } from "../templates/command.js";
import { modelKebab } from "../templates/prisma-model.js";

const COMMAND_PARAMETERS = ["input", "confirmation"];

export function commandNameProblem(
  request: { feature: string; name: string; kind: CommandKindName },
  generated: {
    model: string | null;
    source: string;
    namesNextToSchema: readonly string[];
  },
): string | null {
  const { feature, name, kind } = request;
  const { model, source, namesNextToSchema } = generated;
  const constant = camelCase(name);
  const names = [
    ...topLevelNames(source),
    ...COMMAND_PARAMETERS,
    ...namesNextToSchema,
  ];
  const taken = isDeclarable(constant)
    ? names.find((used, index) => names.indexOf(used) !== index)
    : constant;
  if (taken === undefined) {
    return null;
  }
  const suggestion =
    model === null ? `${name}-${feature}` : `${kind}-${modelKebab(model)}`;
  return `Command name "${name}" clashes with ${taken}, which already has a meaning in the generated code; choose another name such as ${suggestion}`;
}
