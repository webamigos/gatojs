const NOT_DECLARED =
  "gato-cli is not in package.json, so npx can download a stranger's package named gato. Run: npm install -D gato-cli@latest";
const NOT_INSTALLED =
  "node_modules/.bin/gato is missing, so npx can download a stranger's package named gato. Run: npm install";

type Dependencies = Record<string, unknown> | null;
type ParsedPackageJson = {
  dependencies?: Dependencies;
  devDependencies?: Dependencies;
} | null;

function declaresCli(parsed: ParsedPackageJson): boolean {
  return [parsed?.dependencies, parsed?.devDependencies].some(
    (dependencies) => dependencies?.["gato-cli"] !== undefined,
  );
}

export function localCliLines(input: {
  packageJson: string | null;
  binInstalled: boolean;
  workspaceCli: boolean;
}): string[] {
  let parsed: ParsedPackageJson;
  try {
    parsed = JSON.parse(input.packageJson ?? "null");
  } catch {
    // WHY: a package.json with conflict markers does not parse; resolving the conflict comes first.
    return [];
  }
  if (!input.workspaceCli && !declaresCli(parsed)) {
    return [NOT_DECLARED];
  }
  return input.binInstalled ? [] : [NOT_INSTALLED];
}
