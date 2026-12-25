import { locales as configuredLocales } from "@/i18n/locales.generated";
import { locales as generatedLocales } from "./locales.generated";

// WHY: Vitest and tsconfig.test.json replace the aliased list with pl and en. The relative
// import still reads the generated file, so tests accept a config written in the languages
// of the project. In a build both imports are the same list.
export const generatedProjectLocales: readonly string[] = generatedLocales;

const acceptedLocales: readonly string[] = [
  ...configuredLocales,
  ...generatedLocales,
];

export function isProjectLocale(code: string): boolean {
  return acceptedLocales.includes(code);
}
