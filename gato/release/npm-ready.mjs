import { appendFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGES_IN_PUBLISHING_ORDER = ["gato-cli", "create-gato-app"];
const REGISTRY = "https://registry.npmjs.org";
const INSTALL_METADATA = "application/vnd.npm.install-v1+json";
const TIMEOUT_MS = 10_000;

function label({ name, version }) {
  return `${name}@${version}`;
}

export function declaredPackages(rootDir) {
  return PACKAGES_IN_PUBLISHING_ORDER.map((name) => {
    const manifest = `packages/${name}/package.json`;
    const { version } = JSON.parse(
      readFileSync(join(rootDir, manifest), "utf8"),
    );
    if (typeof version !== "string" || version === "") {
      throw new Error(`${manifest} has no version`);
    }
    return { name, version };
  });
}

async function askNpm(name, fetchImpl) {
  try {
    const response = await fetchImpl(`${REGISTRY}/${name}`, {
      headers: { Accept: INSTALL_METADATA },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    const reason = error.cause?.code ?? error.message;
    throw new Error(
      `Could not reach npm for ${name} (${reason}); nothing was released.`,
      { cause: error },
    );
  }
}

function parseVersions(name, body) {
  const unexpected = `npm returned an unexpected answer for ${name}; nothing was released.`;
  let versions;
  try {
    versions = JSON.parse(body)?.versions;
  } catch (error) {
    throw new Error(unexpected, { cause: error });
  }
  if (versions === null || typeof versions !== "object") {
    throw new Error(unexpected);
  }
  return versions;
}

async function publishedVersions(name, fetchImpl) {
  const { status, body } = await askNpm(name, fetchImpl);
  if (status === 404) {
    return {};
  }
  if (status !== 200) {
    throw new Error(
      `npm returned ${status} for ${name}; nothing was released.`,
    );
  }
  return parseVersions(name, body);
}

export async function missingOnNpm(packages, fetchImpl = fetch) {
  const missing = [];
  for (const declared of packages) {
    const versions = await publishedVersions(declared.name, fetchImpl);
    if (!Object.hasOwn(versions, declared.version)) {
      missing.push(declared);
    }
  }
  return missing;
}

function notOnNpmYet(missing) {
  return `Not on npm yet: ${missing.map(label).join(", ")}`;
}

export function heldMessage(missing, sha) {
  return [
    `Release held. ${notOnNpmYet(missing)}.`,
    "For each package, in this order: push the tag if it is not pushed yet, then approve the staged version on npmjs.com.",
    ...missing.map(
      (declared) =>
        `git tag ${label(declared)} ${sha} && git push origin ${label(declared)}`,
    ),
    "The Release workflow checks again every 15 minutes.",
  ].join("\n");
}

function appendWhenSet(file, text) {
  if (file) {
    appendFileSync(file, text);
  }
}

export async function run({
  rootDir,
  env,
  fetchImpl = fetch,
  log = console.log,
  error = console.error,
}) {
  try {
    const packages = declaredPackages(rootDir);
    const missing = await missingOnNpm(packages, fetchImpl);
    if (missing.length === 0) {
      log(`${packages.map(label).join(" and ")} are on npm.`);
      appendWhenSet(env.GITHUB_OUTPUT, "ready=true\n");
      return 0;
    }
    const message = heldMessage(missing, env.GITHUB_SHA || "<sha>");
    log(message);
    log(`::warning title=Release held::${notOnNpmYet(missing)}`);
    appendWhenSet(env.GITHUB_STEP_SUMMARY, `\`\`\`text\n${message}\n\`\`\`\n`);
    appendWhenSet(env.GITHUB_OUTPUT, "ready=false\n");
    return 0;
  } catch (failure) {
    error(failure.message);
    return 1;
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = await run({ rootDir: process.cwd(), env: process.env });
}
