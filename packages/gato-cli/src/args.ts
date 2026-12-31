import { parseArgs, type ParseArgsOptionsConfig } from "node:util";
import { localeCodeProblem } from "./manifest/locale-code.js";
import { localesSchema } from "./manifest/schema.js";
import { LATEST, parseVersion } from "./update/version.js";

export type CreateArgs = {
  target: string;
  modules: string[] | null;
  locales: string[] | null;
  defaultLocale: string | null;
  title: string | null;
  name: string | null;
  adminEmail: string | null;
  yes: boolean;
  setup: boolean;
  install: boolean;
  git: boolean;
  kit: string | null;
  cliSource: string | null;
};

export function parseList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

export function parseLocales(value: string): string[] {
  const parsed = localesSchema.safeParse(parseList(value));
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => issue.message).join("; "),
    );
  }
  return parsed.data;
}

function parseDefaultLocale(value: string | undefined): string | null {
  const code = optionalValue(value, "--default-locale");
  const problem = code === null ? null : localeCodeProblem(code);
  if (problem !== null) {
    throw new Error(problem);
  }
  return code;
}

function translateParseError(
  error: unknown,
  options: ParseArgsOptionsConfig,
): unknown {
  if (!(error instanceof Error) || !("code" in error)) {
    return error;
  }
  const option = error.message.split("'")[1].split(" ")[0];
  if (error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION") {
    return new Error(`Unknown option: ${option}`);
  }
  const takesValue = Object.entries(options).some(
    ([name, config]) => `--${name}` === option && config.type === "string",
  );
  return new Error(
    takesValue
      ? `Option ${option} needs a value`
      : `Option ${option} takes no value`,
  );
}

function optionalValue(
  value: string | undefined,
  option: string,
): string | null {
  if (value === "") {
    throw new Error(`Option ${option} needs a value`);
  }
  return value ?? null;
}

function parseOptions<const T extends ParseArgsOptionsConfig>(
  argv: string[],
  options: T,
) {
  try {
    return parseArgs({ args: argv, allowPositionals: true, options });
  } catch (error) {
    throw translateParseError(error, options);
  }
}

function assertMaxPositionals(positionals: string[], allowed: number): void {
  const unexpected = positionals[allowed];
  if (unexpected !== undefined) {
    throw new Error(`Unexpected argument: ${unexpected}`);
  }
}

export function parseCreateArgs(argv: string[]): CreateArgs {
  const { values, positionals } = parseOptions(argv, {
    modules: { type: "string" },
    locales: { type: "string" },
    "default-locale": { type: "string" },
    title: { type: "string" },
    name: { type: "string" },
    "admin-email": { type: "string" },
    setup: { type: "boolean", default: false },
    yes: { type: "boolean", default: false },
    "no-install": { type: "boolean", default: false },
    "no-git": { type: "boolean", default: false },
    source: { type: "string" },
    "cli-source": { type: "string" },
  });
  const [target] = positionals;
  if (target === undefined) {
    throw new Error("Specify the project directory");
  }
  assertMaxPositionals(positionals, 1);
  if (values.setup && values["no-install"]) {
    throw new Error("--setup needs dependencies installed (drop --no-install)");
  }
  return {
    target,
    modules: values.modules === undefined ? null : parseList(values.modules),
    locales: values.locales === undefined ? null : parseLocales(values.locales),
    defaultLocale: parseDefaultLocale(values["default-locale"]),
    title: values.title ?? null,
    name: optionalValue(values.name, "--name"),
    adminEmail: values["admin-email"] ?? null,
    yes: values.yes,
    setup: values.setup,
    install: !values["no-install"],
    git: !values["no-git"],
    kit: optionalValue(values.source, "--source"),
    cliSource: optionalValue(values["cli-source"], "--cli-source"),
  };
}

export type AddArgs = {
  modules: string[];
  kit: string | null;
  install: boolean;
};

export function parseAddArgs(argv: string[]): AddArgs {
  const { values, positionals } = parseOptions(argv, {
    source: { type: "string" },
    "no-install": { type: "boolean", default: false },
  });
  if (positionals.length === 0) {
    throw new Error("Specify the module name");
  }
  return {
    modules: positionals,
    kit: optionalValue(values.source, "--source"),
    install: !values["no-install"],
  };
}

export type RemoveArgs = { module: string; force: boolean; install: boolean };

export function parseRemoveArgs(argv: string[]): RemoveArgs {
  const { values, positionals } = parseOptions(argv, {
    force: { type: "boolean", default: false },
    "no-install": { type: "boolean", default: false },
  });
  const [module] = positionals;
  if (module === undefined) {
    throw new Error("Specify the module name");
  }
  assertMaxPositionals(positionals, 1);
  return { module, force: values.force, install: !values["no-install"] };
}

export type ListArgs = { kit: string | null };

export function parseListArgs(argv: string[]): ListArgs {
  const { values, positionals } = parseOptions(argv, {
    source: { type: "string" },
  });
  assertMaxPositionals(positionals, 0);
  return { kit: optionalValue(values.source, "--source") };
}

export type UpdateArgs = {
  version: string;
  kit: string | null;
  fromKit: string | null;
  dryRun: boolean;
  install: boolean;
};

export function parseUpdateArgs(argv: string[]): UpdateArgs {
  const { values, positionals } = parseOptions(argv, {
    source: { type: "string" },
    "from-source": { type: "string" },
    "dry-run": { type: "boolean", default: false },
    "no-install": { type: "boolean", default: false },
  });
  const [version] = positionals;
  if (version === undefined) {
    throw new Error(
      "Specify the GatoJS version, or use latest: npx gato update latest",
    );
  }
  assertMaxPositionals(positionals, 1);
  return {
    version: version === LATEST ? LATEST : parseVersion(version),
    kit: optionalValue(values.source, "--source"),
    fromKit: optionalValue(values["from-source"], "--from-source"),
    dryRun: values["dry-run"],
    install: !values["no-install"],
  };
}

export type DoctorArgs = { files: boolean; jobs: boolean; agents: boolean };

export function parseDoctorArgs(argv: string[]): DoctorArgs {
  const { values, positionals } = parseOptions(argv, {
    files: { type: "boolean", default: false },
    jobs: { type: "boolean", default: false },
    agents: { type: "boolean", default: false },
  });
  assertMaxPositionals(positionals, 0);
  return { files: values.files, jobs: values.jobs, agents: values.agents };
}

export type LocalesArgs = {
  codes: string[] | null;
  defaultLocale: string | null;
  fill: string | null;
};

export function parseLocalesArgs(argv: string[]): LocalesArgs {
  const { values, positionals } = parseOptions(argv, {
    default: { type: "string" },
  });
  const defaultLocale = optionalValue(values.default, "--default");
  const [first] = positionals;
  if (first === "fill") {
    const [, code] = positionals;
    if (code === undefined) {
      throw new Error(
        "Specify the locale to fill: npx gato locales fill <code>",
      );
    }
    assertMaxPositionals(positionals, 2);
    if (defaultLocale !== null) {
      throw new Error("gato locales fill takes no --default");
    }
    return { codes: null, defaultLocale: null, fill: code };
  }
  assertMaxPositionals(positionals, 1);
  return {
    codes: first === undefined ? null : parseList(first),
    defaultLocale,
    fill: null,
  };
}

export type EjectArgs = {
  file: string;
  reason: string | null;
  undo: boolean;
  kit: string | null;
};

export function parseEjectArgs(argv: string[]): EjectArgs {
  const { values, positionals } = parseOptions(argv, {
    reason: { type: "string" },
    undo: { type: "boolean", default: false },
    source: { type: "string" },
  });
  const [file] = positionals;
  if (file === undefined) {
    throw new Error("Specify the file to eject");
  }
  assertMaxPositionals(positionals, 1);
  if (values.undo && values.reason !== undefined) {
    throw new Error("--undo takes no --reason");
  }
  if (!values.undo && values.source !== undefined) {
    throw new Error("--source is only used with --undo");
  }
  const reason = values.reason?.trim() ?? "";
  if (!values.undo && reason === "") {
    throw new Error('Specify why the file is ejected: --reason "<why>"');
  }
  return {
    file,
    reason: values.undo ? null : reason,
    undo: values.undo,
    kit: optionalValue(values.source, "--source"),
  };
}

export type NewArgs = {
  positionals: string[];
  values: Record<string, string | boolean | undefined>;
  dryRun: boolean;
  json: boolean;
  generate: boolean;
};

export function parseNewArgs(
  argv: string[],
  kind: { positionals: readonly string[]; options: ParseArgsOptionsConfig },
): NewArgs {
  const { values, positionals } = parseOptions(argv, {
    ...kind.options,
    "dry-run": { type: "boolean", default: false },
    json: { type: "boolean", default: false },
    "no-generate": { type: "boolean", default: false },
  });
  assertMaxPositionals(positionals, kind.positionals.length);
  const {
    "dry-run": dryRun,
    json,
    "no-generate": noGenerate,
    ...kindValues
  } = values as Record<string, string | boolean | undefined>;
  return {
    positionals,
    values: kindValues,
    dryRun: dryRun === true,
    json: json === true,
    generate: noGenerate !== true,
  };
}
