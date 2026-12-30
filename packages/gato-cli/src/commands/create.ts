import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseList, parseLocales } from "../args.js";
import { renderAgentsProject } from "../assemble/agents-project.js";
import { copyFiles } from "../assemble/copy.js";
import {
  projectPackageJson,
  stripUninstalledModuleScripts,
  withCliDependency,
  withoutRepositoryScripts,
} from "../assemble/package-json.js";
import { projectPackageLock } from "../assemble/package-lock.js";
import {
  generatedVariables,
  withGeneratedSecrets,
} from "../assemble/secrets.js";
import { projectNames } from "../assemble/project-names.js";
import type { ProjectNames } from "../assemble/project-names.js";
import { moduleFiles, resolveModules } from "../assemble/resolve-modules.js";
import { generate } from "../generate/index.js";
import { compareCodePoint } from "../compare.js";
import { fillLocale } from "../locales/files.js";
import { assemblableFiles } from "../source/files.js";
import { readSourceConfig } from "../source/config.js";
import { readSourceManifests } from "../source/config.js";
import type { SourceConfig } from "../source/config.js";
import { assertSupportedGatoFormat } from "../source/format.js";
import { readState, writeState } from "../manifest/state.js";
import type { ModuleManifest } from "../manifest/schema.js";
import type { Prompter, SelectChoice } from "../process/prompter.js";
import type { Runner } from "../process/runner.js";

export type CreateOptions = {
  target: string;
  kitDir: string;
  modules: string[] | null;
  locales: string[] | null;
  defaultLocale: string | null;
  title: string | null;
  name?: string | null;
  adminEmail: string | null;
  yes: boolean;
  setup: boolean;
  install: boolean;
  git: boolean;
  cliSource?: string | null;
  cliDependency?: string | null;
  runner: Runner;
  prompter: Prompter;
  log: (line: string) => void;
};

type Answers = {
  modules: string[];
  locales: string[];
  defaultLocale: string;
  title: string | null;
  adminEmail: string | null;
  setup: boolean;
};

const DEFAULT_LOCALES = "en";
const SOURCE_LOCALE = "en";
const CORE_MESSAGES_DIR = "src/app/messages";
const OTHER_LOCALES_QUESTION =
  "Other language codes (comma separated, empty = none)";
const DEFAULT_LOCALE_QUESTION = "Default language";
const SETUP_QUESTION =
  "Start the database, run migrations and admin:create now? [y/N]";

async function isNonEmptyDirectory(dir: string): Promise<boolean> {
  if (!existsSync(dir)) {
    return false;
  }
  return (await readdir(dir)).length > 0;
}

async function shippedLocaleChoices(kitDir: string): Promise<SelectChoice[]> {
  const entries = await readdir(join(kitDir, CORE_MESSAGES_DIR)).catch(
    () => [] as string[],
  );
  return entries
    .filter((entry) => entry.endsWith(".json"))
    .map((entry) => entry.slice(0, -".json".length))
    .sort(compareCodePoint)
    .map((code) => ({
      value: code,
      label: code,
      checked: code === SOURCE_LOCALE,
    }));
}

async function askLocales(options: CreateOptions): Promise<string[]> {
  const { prompter, yes } = options;
  if (options.locales !== null) {
    return parseLocales(options.locales.join(","));
  }
  if (yes) {
    return parseLocales(DEFAULT_LOCALES);
  }
  const chosen = await prompter.select(
    "Languages",
    await shippedLocaleChoices(options.kitDir),
  );
  const other = await prompter.ask(OTHER_LOCALES_QUESTION, "");
  return parseLocales([...chosen, ...parseList(other)].join(","));
}

async function chooseOne(
  prompter: Prompter,
  question: string,
  choices: SelectChoice[],
): Promise<string> {
  if (prompter.choose !== undefined) {
    return prompter.choose(question, choices);
  }
  const [first] = await prompter.select(question, choices);
  return first;
}

async function askDefaultLocale(
  options: CreateOptions,
  locales: string[],
): Promise<string> {
  let defaultLocale = options.defaultLocale;
  if (
    defaultLocale === null &&
    options.locales === null &&
    locales.length > 1
  ) {
    defaultLocale = await chooseOne(
      options.prompter,
      DEFAULT_LOCALE_QUESTION,
      locales.map((code) => ({ value: code, label: code })),
    );
  }
  defaultLocale ??= locales[0];
  if (!locales.includes(defaultLocale)) {
    throw new Error(
      `default locale "${defaultLocale}" is not in locales: ${locales.join(", ")}`,
    );
  }
  return defaultLocale;
}

function moduleChoices(manifests: ModuleManifest[]): SelectChoice[] {
  return manifests
    .filter((manifest) => manifest.name !== "core")
    .map((manifest) => ({
      value: manifest.name,
      label: `${manifest.name} — ${manifest.description}`,
    }));
}

async function collectAnswers(
  options: CreateOptions,
  manifests: ModuleManifest[],
  names: ProjectNames,
): Promise<Answers> {
  const { prompter, yes } = options;
  let modules = options.modules ?? [];
  const choices = moduleChoices(manifests);
  if (options.modules === null && !yes && choices.length > 0) {
    modules = await prompter.select("Modules", choices);
  }
  const locales = await askLocales(options);
  const defaultLocale = await askDefaultLocale(options, locales);
  let title = options.title;
  if (title === null && !yes) {
    title = await prompter.ask("Display name", names.name);
  }
  let adminEmail = options.adminEmail;
  if (adminEmail === null && !yes) {
    const answer = await prompter.ask("Admin email (empty = skip)", "");
    adminEmail = answer === "" ? null : answer;
  }
  let setup = options.setup;
  if (!setup && !yes && options.install) {
    setup = await prompter.confirm(SETUP_QUESTION, false);
  }
  return { modules, locales, defaultLocale, title, adminEmail, setup };
}

async function removeDirectoryContents(dir: string): Promise<void> {
  for (const entry of await readdir(dir)) {
    await rm(join(dir, entry), { recursive: true });
  }
}

async function discardAssembly(dir: string, existed: boolean): Promise<void> {
  if (existed) {
    await removeDirectoryContents(dir);
  } else {
    await rm(dir, { recursive: true });
  }
}

async function assemble(input: {
  options: CreateOptions;
  projectDir: string;
  config: SourceConfig;
  manifests: ModuleManifest[];
  catalog: ModuleManifest[];
  names: ProjectNames;
  locales: string[];
  defaultLocale: string;
}): Promise<void> {
  const {
    options,
    projectDir,
    config,
    manifests,
    catalog,
    names,
    locales,
    defaultLocale,
  } = input;
  const available = await assemblableFiles(options.kitDir, config);
  const modules: Record<
    string,
    { version: string; manifest: ModuleManifest; files: Record<string, string> }
  > = {};
  for (const manifest of manifests) {
    const files = await copyFiles({
      kitDir: options.kitDir,
      projectDir,
      files: moduleFiles(manifest, available),
      config,
      names,
    });
    modules[manifest.name] = { version: manifest.version, manifest, files };
  }
  const agentsProjectPath = join(projectDir, "AGENTS.project.md");
  if (!existsSync(agentsProjectPath)) {
    await writeFile(
      agentsProjectPath,
      renderAgentsProject({ projectName: names.name }),
    );
  }
  const packageJsonPath = join(projectDir, "package.json");
  await writeFile(
    packageJsonPath,
    withCliDependency(
      stripUninstalledModuleScripts(
        projectPackageJson(
          withoutRepositoryScripts(
            await readFile(packageJsonPath, "utf8"),
            config.gatoOnly,
          ),
          manifests,
          names,
        ),
        manifests,
        catalog,
      ),
      options.cliDependency ?? null,
    ),
  );
  const packageLockPath = join(projectDir, "package-lock.json");
  await writeFile(
    packageLockPath,
    projectPackageLock(await readFile(packageLockPath, "utf8"), {
      kitOnly: config.gatoOnly,
      names,
    }),
  );
  await writeState(projectDir, {
    kitVersion: config.version,
    kitRepo: config.repo,
    kitFormat: config.gatoFormat,
    project: { name: names.name, slug: names.slug },
    locales,
    defaultLocale,
    modules,
    projectModules: {},
    ejected: {},
  });
  const state = await readState(projectDir);
  for (const locale of locales) {
    await fillLocale(projectDir, state, locale);
  }
  await generate(projectDir);
}

async function writeEnvFile(
  projectDir: string,
  adminEmail: string | null,
  manifests: ModuleManifest[],
): Promise<void> {
  const example = await readFile(join(projectDir, ".env.example"), "utf8");
  let env = withGeneratedSecrets(
    example,
    generatedVariables(manifests),
    randomBytes,
  );
  if (adminEmail !== null) {
    env = env.replace(/^ADMIN_EMAIL=.*/m, () => `ADMIN_EMAIL=${adminEmail}`);
  }
  const envPath = join(projectDir, ".env");
  await writeFile(envPath, env, { mode: 0o600 });
  await chmod(envPath, 0o600);
}

async function commitInitial(
  options: CreateOptions,
  projectDir: string,
  version: string,
): Promise<void> {
  const { runner, log } = options;
  try {
    await runner("git", ["add", "-A"], projectDir);
    await runner(
      "git",
      [
        "commit",
        "-q",
        "--no-verify",
        "-m",
        `chore: initial commit from GatoJS v${version}`,
      ],
      projectDir,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(
      `Warning: no commit created (${message}). Configure git and commit by hand.`,
    );
  }
}

async function runSetup(
  options: CreateOptions,
  projectDir: string,
  adminEmail: string | null,
): Promise<void> {
  const { runner } = options;
  await runner("docker", ["compose", "up", "-d", "--wait"], projectDir);
  await runner(
    "npx",
    ["prisma", "migrate", "dev", "--name", "init"],
    projectDir,
  );
  if (adminEmail !== null) {
    await runner(
      "npm",
      ["run", "admin:create", "--", "--email", adminEmail],
      projectDir,
    );
  }
}

const ADMIN_EMAIL_PLACEHOLDER = "<your-email>";

function setupSteps(adminEmail: string | null): string[] {
  return [
    "docker compose up -d",
    "npx prisma migrate dev --name init",
    `npm run admin:create -- --email ${adminEmail ?? ADMIN_EMAIL_PLACEHOLDER}`,
  ];
}

function nextSteps(input: {
  projectDir: string;
  install: boolean;
  git: boolean;
  setupDone: boolean;
  adminEmail: string | null;
}): string[] {
  const steps = [`cd ${input.projectDir}`];
  if (!input.install) {
    steps.push("npm install");
    if (input.git) {
      steps.push('git add -A && git commit -m "chore: initial commit"');
    }
  }
  if (!input.setupDone) {
    steps.push(...setupSteps(input.adminEmail));
  }
  steps.push("npm run dev");
  return steps;
}

function assertKitDir(kitDir: string): void {
  if (!existsSync(kitDir)) {
    throw new Error(`--source: ${kitDir} does not exist`);
  }
  if (
    !existsSync(join(kitDir, "gato/gato.json")) &&
    !existsSync(join(kitDir, "kit/kit.json"))
  ) {
    throw new Error(`${kitDir} is not a GatoJS checkout (no gato/gato.json)`);
  }
}

export async function create(
  options: CreateOptions,
): Promise<{ projectDir: string; modules: string[] }> {
  const projectDir = resolve(options.target);
  if (options.cliSource && !existsSync(options.cliSource)) {
    throw new Error(`--cli-source: ${options.cliSource} does not exist`);
  }
  const names = projectNames(projectDir, options.title, options.name);
  const existed = existsSync(projectDir);
  if (await isNonEmptyDirectory(projectDir)) {
    throw new Error(`Directory ${projectDir} exists and is not empty`);
  }
  assertKitDir(options.kitDir);
  const config = await readSourceConfig(options.kitDir);
  assertSupportedGatoFormat(config.gatoFormat);
  const available = await readSourceManifests(options.kitDir);
  const answers = await collectAnswers(options, available, names);
  const runSetupSteps = options.install && answers.setup;
  const resolved = resolveModules(answers.modules, available);
  const finalNames = projectNames(projectDir, answers.title, options.name);

  if (await isNonEmptyDirectory(projectDir)) {
    throw new Error(`Directory ${projectDir} exists and is not empty`);
  }
  await mkdir(projectDir, { recursive: true });
  try {
    await assemble({
      options,
      projectDir,
      config,
      manifests: resolved,
      catalog: available,
      names: finalNames,
      locales: answers.locales,
      defaultLocale: answers.defaultLocale,
    });
  } catch (error) {
    await discardAssembly(projectDir, existed).catch(() => undefined);
    throw error;
  }
  await writeEnvFile(projectDir, answers.adminEmail, resolved);

  if (options.git) {
    await options.runner("git", ["init", "-q"], projectDir);
  }
  if (options.install) {
    try {
      await options.runner("npm", ["install"], projectDir);
    } catch {
      throw new Error(
        `Project created at ${projectDir}, but npm install failed. Run: cd ${projectDir} && npm install`,
      );
    }
  }
  if (options.git && options.install) {
    await commitInitial(options, projectDir, config.version);
  }
  if (runSetupSteps) {
    try {
      await runSetup(options, projectDir, answers.adminEmail);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const steps = [
        `cd ${projectDir}`,
        ...setupSteps(answers.adminEmail),
        "npm run dev",
      ];
      throw new Error(
        `Project created at ${projectDir}, but the setup failed (${message}). Continue with:\n${steps.join("\n")}`,
        { cause: error },
      );
    }
  }
  for (const step of nextSteps({
    projectDir,
    install: options.install,
    git: options.git,
    setupDone: runSetupSteps,
    adminEmail: answers.adminEmail,
  })) {
    options.log(step);
  }
  return { projectDir, modules: resolved.map((manifest) => manifest.name) };
}
