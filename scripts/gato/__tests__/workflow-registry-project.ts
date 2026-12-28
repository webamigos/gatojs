import { realpath, symlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import {
  projectWithAuthFiles,
  writeProjectFile,
} from "../../../packages/gato-cli/src/__tests__/auth-plugins-kit";
import { generate } from "../../../packages/gato-cli/src/generate/index";

const repository = resolve(import.meta.dirname, "../../..");
const servers: ViteDevServer[] = [];

interface RegistryService {
  registeredWorkflows(): Promise<{ workflow: { key: string } }[]>;
}

export const invoiceDefinition = (
  imported = "",
) => `import { defineWorkflow } from "@/features/workflows/define-workflow";
${imported}
export const invoiceWorkflow = defineWorkflow({
  key: "invoices.invoice",
  model: "Invitation",
  field: "status",
  initial: "draft",
  statuses: {
    draft: { labelKey: "status-draft", badge: "secondary" },
    submitted: { labelKey: "status-submitted", badge: "info" },
  },
  transitions: {
    submit: { from: ["draft"], to: "submitted", permission: null, labelKey: "transition-submit" },
  },
});
`;

export const INVOICES_REGISTRATION = `import { defineWorkflows, registered } from "@/features/workflows/register";
import { invoiceWorkflow } from "./invoice-workflow";

export const workflows = defineWorkflows([
  registered({
    workflow: invoiceWorkflow,
    labelKey: "invoice",
    event: "invoices.invoice-transitioned",
    describe: ({ id, email }) => ({ label: email, href: "/invoices/" + id }),
  }),
]);
`;

export const REQUESTS_REGISTRATION = `import { defineWorkflow } from "@/features/workflows/define-workflow";
import { defineWorkflows, registered } from "@/features/workflows/register";

export const workflows = defineWorkflows([
  registered({
    workflow: defineWorkflow({
      key: "requests.sample",
      model: "Invitation",
      field: "status",
      initial: "open",
      statuses: { open: { labelKey: "status-open", badge: "info" } },
      transitions: {},
    }),
    labelKey: "request",
    event: "requests.request-transitioned",
    describe: ({ id }) => ({ label: id, href: "/requests/" + id }),
  }),
]);
`;

const moduleFile = (
  key: string,
) => `import { defineModule } from "@/shared/lib/modules/define-module";

export default defineModule({ key: "${key}", nav: [], routePrefixes: [] });
`;

export interface GeneratedProject {
  load(file: string): Promise<Record<string, unknown>>;
  registeredKeys(): Promise<string[]>;
}

// WHY: the registry is the real output of gato generate, evaluated with the code of this repository.
// Only the generated registries, the config and the two features come from the temporary project.
export async function generatedProject(
  files: Record<string, string>,
): Promise<GeneratedProject> {
  const dir = await realpath(
    await projectWithAuthFiles({
      invoices: 'export const authPlugin = { id: "invoices" };\n',
      requests: 'export const authPlugin = { id: "requests" };\n',
    }),
  );
  await symlink(join(repository, "node_modules"), join(dir, "node_modules"));
  await writeProjectFile(dir, "src/gato.config.ts", "export default {};\n");
  await writeProjectFile(
    dir,
    "src/features/invoices/module.ts",
    moduleFile("invoices"),
  );
  await writeProjectFile(
    dir,
    "src/features/requests/module.ts",
    moduleFile("requests"),
  );
  for (const [file, source] of Object.entries(files)) {
    await writeProjectFile(dir, file, source);
  }
  await generate(dir);
  const server = await createServer({
    configFile: false,
    root: repository,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
    resolve: {
      alias: [
        {
          find: /^@\/(server-registry|modules\.data)\.generated$/,
          replacement: `${join(dir, "src")}/$1.generated.ts`,
        },
        {
          find: /^@\/gato\.config$/,
          replacement: join(dir, "src/gato.config.ts"),
        },
        {
          find: /^@\/features\/(invoices|requests)\//,
          replacement: `${join(dir, "src/features")}/$1/`,
        },
        {
          find: /^server-only$/,
          replacement: join(repository, "node_modules/server-only/empty.js"),
        },
        { find: /^@\//, replacement: `${join(repository, "src")}/` },
      ],
    },
  });
  servers.push(server);
  return {
    load: (file) => server.ssrLoadModule(join(dir, file)),
    registeredKeys: async () => {
      const { registeredWorkflows } = (await server.ssrLoadModule(
        join(repository, "src/features/workflows/services/registry.ts"),
      )) as unknown as RegistryService;
      return (await registeredWorkflows()).map(({ workflow }) => workflow.key);
    },
  };
}

export async function closeGeneratedProjects(): Promise<void> {
  await Promise.all(servers.splice(0).map((server) => server.close()));
}
