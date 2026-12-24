const NOT_DECLARED =
  "gato-cli is not in package.json, so npx can download a stranger's package named gato. Run: npm install -D gato-cli@latest";
const NOT_INSTALLED =
  "node_modules/.bin/gato is missing, so npx can download a stranger's package named gato. Run: npm install";

type Dependencies = Record<string, unknown> | null;

function declaresCli(packageJson: string | null): boolean {
  let parsed: {
    dependencies?: Dependencies;
    devDependencies?: Dependencies;
  } | null;
  try {
    parsed = JSON.parse(packageJson ?? "null");
  } catch {
    return false;
  }
  return [parsed?.dependencies, parsed?.devDependencies].some(
    (dependencies) => dependencies?.["gato-cli"] !== undefined,
  );
}

export function localCliLines(input: {
  packageJson: string | null;
  binInstalled: boolean;
  workspaceCli: boolean;
}): string[] {
  if (!input.workspaceCli && !declaresCli(input.packageJson)) {
    return [NOT_DECLARED];
  }
  return input.binInstalled ? [] : [NOT_INSTALLED];
}
