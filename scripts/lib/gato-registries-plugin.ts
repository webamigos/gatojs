import type { Plugin } from "vitest/config";

const GENERATED_FILE = /\/src\/[^/]+\.generated\.ts$/;
const CONFIG_IMPORT = 'import gatoConfig from "@/gato.config";';
const CONFIG_OF_THE_TEST =
  'import projectConfig from "@/gato.config"; const gatoConfig = globalThis[Symbol.for("gato.test.registry-config")]?.(projectConfig) ?? projectConfig;';

// WHY: many tests replace @/gato.config with their own object, so the modules of the project can
// only be left out where the generated registries read the config (src/test/gato-registries.ts).
export function gatoRegistriesPlugin() {
  return {
    name: "gato-registries",
    enforce: "pre",
    transform(code: string, id: string) {
      return GENERATED_FILE.test(id.split("?")[0] ?? "") &&
        code.includes(CONFIG_IMPORT)
        ? { code: code.replace(CONFIG_IMPORT, CONFIG_OF_THE_TEST), map: null }
        : null;
    },
  } satisfies Plugin;
}
