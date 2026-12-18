const ID_PARAMETER = /^id\s*:\s*string\s*,?$/;

export function detectQuery(
  source: string,
  exportName: string,
): { kind: "list" | "get" } | null {
  const declaration = new RegExp(
    `export\\s+(?:async\\s+)?function\\s+${exportName}\\s*\\(([^)]*)\\)`,
  ).exec(source);
  if (declaration === null) {
    return null;
  }
  const parameters = declaration[1].trim();
  if (parameters === "") {
    return { kind: "list" };
  }
  return ID_PARAMETER.test(parameters) ? { kind: "get" } : null;
}
