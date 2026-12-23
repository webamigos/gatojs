import {
  mkdir,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { transform } from "esbuild";

export const NAV_ICONS_FILE = "src/nav-icons.generated.ts";
export const NOT_CHECKED_NOTE =
  "Icon names were not checked: lucide-react is not installed. Run npm install, then npm run gato -- generate";
export const NO_LIST_NOTE =
  "lucide-react is installed, but its icon list was not found, so icon names were not checked.";

const LIBRARY_DIR = "node_modules/lucide-react";

async function write(dir: string, path: string, content: string) {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

export async function installLucide(
  dir: string,
  names: readonly string[],
): Promise<void> {
  const entries = names.map(
    (name) => `  "${name}": () => import('./icons/${name}.js'),`,
  );
  await write(
    dir,
    `${LIBRARY_DIR}/package.json`,
    '{ "name": "lucide-react", "version": "9.9.9" }\n',
  );
  await write(
    dir,
    `${LIBRARY_DIR}/dist/esm/dynamicIconImports.js`,
    [
      "/**",
      " * @license lucide-react v9.9.9 - ISC",
      " */",
      "",
      "const dynamicIconImports = {",
      ...entries,
      "};",
      "",
      "export { dynamicIconImports as default };",
      "",
    ].join("\n"),
  );
}

export async function installLucidePackage(
  dir: string,
  files: Record<string, string> = {},
  packageJson: Record<string, unknown> = {},
): Promise<void> {
  await write(
    dir,
    `${LIBRARY_DIR}/package.json`,
    `${JSON.stringify({ name: "lucide-react", version: "9.9.9", ...packageJson })}\n`,
  );
  for (const [path, content] of Object.entries(files)) {
    await write(dir, `${LIBRARY_DIR}/${path}`, content);
  }
}

export async function treeWithTimes(
  dir: string,
): Promise<Record<string, string>> {
  const tree: Record<string, string> = {};
  const paths = await readdir(dir, { recursive: true });
  for (const path of ["", ...paths]) {
    const full = join(dir, path);
    const stats = await stat(full, { bigint: true });
    const content = stats.isDirectory()
      ? "directory"
      : await readFile(full, "base64");
    tree[path] = `${stats.mtimeNs} ${content}`;
  }
  return tree;
}

export async function uninstallLucide(dir: string): Promise<void> {
  await rm(join(dir, LIBRARY_DIR), { recursive: true, force: true });
}

export function moduleSource(icon: string): string {
  return `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({
  key: "fixture",
  nav: [
    { href: "/fixture", labelKey: "nav", icon: "${icon}", order: 1 },
  ],
  routePrefixes: ["/fixture"],
});
`;
}

export async function writeModule(
  dir: string,
  feature: string,
  source: string,
): Promise<void> {
  await write(dir, `src/features/${feature}/module.ts`, source);
}

export async function addProjectModule(
  dir: string,
  feature: string,
  source: string,
): Promise<void> {
  const path = join(dir, ".gato/state.json");
  const state = JSON.parse(await readFile(path, "utf8")) as {
    projectModules?: Record<string, unknown>;
  };
  state.projectModules = {
    ...state.projectModules,
    [feature]: {
      manifest: {
        name: feature,
        version: "0.1.0",
        description: feature,
        files: [`src/features/${feature}/**`],
      },
    },
  };
  await writeFile(path, `${JSON.stringify(state, null, 2)}\n`);
  await writeModule(dir, feature, source);
}

type EjectableState = {
  modules: Record<string, unknown>;
  ejected?: Record<string, { reason: string; ejectedAt: string }>;
};

async function changeState(
  dir: string,
  change: (state: EjectableState) => EjectableState,
): Promise<void> {
  const path = join(dir, ".gato/state.json");
  const state = JSON.parse(await readFile(path, "utf8")) as EjectableState;
  await writeFile(path, `${JSON.stringify(change(state), null, 2)}\n`);
}

export async function addGatoModule(
  dir: string,
  feature: string,
  source: string,
): Promise<void> {
  await changeState(dir, (state) => ({
    ...state,
    modules: {
      ...state.modules,
      [feature]: {
        version: "1.0.0",
        manifest: {
          name: feature,
          version: "1.0.0",
          description: feature,
          files: [`src/features/${feature}/**`],
        },
        files: { [`src/features/${feature}/module.ts`]: "0".repeat(64) },
      },
    },
  }));
  await writeModule(dir, feature, source);
}

export async function markEjected(dir: string, file: string): Promise<void> {
  await changeState(dir, (state) => ({
    ...state,
    ejected: {
      ...state.ejected,
      [file]: { reason: "custom", ejectedAt: "2026-12-23" },
    },
  }));
}

export function lucideImports(source: string): string[] {
  return [
    ...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"lucide-react"/g),
  ].flatMap((match) =>
    match[1]
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== ""),
  );
}

export async function evaluateNavIcons(
  source: string,
): Promise<Record<string, unknown>> {
  const { code } = await transform(source, { loader: "ts", format: "cjs" });
  const module = { exports: {} as { navIcons: Record<string, unknown> } };
  runInNewContext(code, {
    module,
    exports: module.exports,
    require: () => new Proxy({}, { get: (_target, name) => name }),
  });
  return { ...module.exports.navIcons };
}

export async function generatedNavIcons(
  dir: string,
): Promise<Record<string, unknown>> {
  return evaluateNavIcons(await readFile(join(dir, NAV_ICONS_FILE), "utf8"));
}
