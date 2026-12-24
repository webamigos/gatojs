import { generate } from "../generate/index.js";
import { checkNavIcons } from "../generate/nav-icons.js";
import { localeCodeProblem } from "../manifest/locale-code.js";
import { localesSchema } from "../manifest/schema.js";
import type { GatoState } from "../manifest/schema.js";
import { readState, writeState } from "../manifest/state.js";
import {
  applyLocaleFill,
  isShippedLocale,
  planLocaleFill,
  shippedLocales,
} from "../locales/files.js";
import type { PlannedWrite } from "../locales/files.js";

export type LocalesOptions = {
  projectDir: string;
  codes: string[] | null;
  defaultLocale: string | null;
  fill: string | null;
};

function assertLocaleCode(code: string): void {
  const problem = localeCodeProblem(code);
  if (problem !== null) {
    throw new Error(problem);
  }
}

function validLocales(codes: string[]): string[] {
  const parsed = localesSchema.safeParse(codes);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => issue.message).join("; "),
    );
  }
  return parsed.data;
}

function chooseDefault(
  state: GatoState,
  codes: readonly string[],
  requested: string | null,
): string {
  if (requested !== null) {
    if (!codes.includes(requested)) {
      throw new Error(
        `default locale "${requested}" is not in locales: ${codes.join(", ")}`,
      );
    }
    return requested;
  }
  return codes.includes(state.defaultLocale) ? state.defaultLocale : codes[0];
}

function summary(codes: readonly string[], defaultLocale: string): string {
  return `locales: ${codes.join(", ")} (default ${defaultLocale})`;
}

function listLocales(state: GatoState): string[] {
  const shipped = shippedLocales(state);
  return [
    summary(state.locales, state.defaultLocale),
    `shipped by GatoJS: ${shipped.length === 0 ? "none" : shipped.join(", ")}`,
  ];
}

async function regenerate(projectDir: string): Promise<string[]> {
  const { changed, notes } = await generate(projectDir);
  return [...changed.map((file) => `changed ${file}`), ...notes];
}

async function fillOne(projectDir: string, locale: string): Promise<string[]> {
  assertLocaleCode(locale);
  const state = await readState(projectDir);
  if (isShippedLocale(state, locale)) {
    return [`${locale} is shipped by GatoJS: nothing to fill`];
  }
  if (!state.locales.includes(locale)) {
    throw new Error(
      `locale "${locale}" is not in locales: ${state.locales.join(", ")}; add it with npx gato locales`,
    );
  }
  const planned = await planLocaleFill(projectDir, state, locale);
  if (planned.length === 0) {
    return [`${locale}: nothing to fill`];
  }
  await checkNavIcons(projectDir, state);
  const report = await applyLocaleFill(projectDir, planned);
  return [...report, ...(await regenerate(projectDir))];
}

async function setLocales(
  projectDir: string,
  requestedCodes: string[] | null,
  requestedDefault: string | null,
): Promise<string[]> {
  const validated =
    requestedCodes === null ? null : validLocales(requestedCodes);
  const state = await readState(projectDir);
  const codes = validated ?? state.locales;
  const defaultLocale = chooseDefault(state, codes, requestedDefault);
  const planned: PlannedWrite[] = [];
  for (const locale of codes) {
    if (!isShippedLocale(state, locale)) {
      planned.push(...(await planLocaleFill(projectDir, state, locale)));
    }
  }
  await checkNavIcons(projectDir, state);
  const report = await applyLocaleFill(projectDir, planned);
  await writeState(projectDir, { ...state, locales: codes, defaultLocale });
  return [
    ...report,
    ...(await regenerate(projectDir)),
    summary(codes, defaultLocale),
  ];
}

export async function locales(options: LocalesOptions): Promise<string[]> {
  if (options.fill !== null) {
    return fillOne(options.projectDir, options.fill);
  }
  if (options.codes === null && options.defaultLocale === null) {
    return listLocales(await readState(options.projectDir));
  }
  return setLocales(options.projectDir, options.codes, options.defaultLocale);
}
