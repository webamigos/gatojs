import type { RegisteredWorkflow } from "../register";

interface WorkflowsLoader {
  readonly module: string;
  readonly value: {
    readonly load: () => Promise<{
      readonly workflows: readonly RegisteredWorkflow[];
    }>;
  };
}

interface FeatureWorkflows {
  readonly module: string;
  readonly value: readonly RegisteredWorkflow[];
}

function assertOwners(features: readonly FeatureWorkflows[]): void {
  for (const { module, value } of features) {
    const foreign = value.find(({ workflow }) => workflow.module !== module);
    if (foreign !== undefined) {
      throw new Error(
        `workflow ${foreign.workflow.key} is registered by ${module}`,
      );
    }
  }
}

function assertUnique(entries: readonly RegisteredWorkflow[]): void {
  const keys = new Set<string>();
  for (const { workflow } of entries) {
    if (keys.has(workflow.key)) {
      throw new Error(`workflow ${workflow.key} is registered twice`);
    }
    keys.add(workflow.key);
  }
}

export async function registeredWorkflows(): Promise<
  readonly RegisteredWorkflow[]
> {
  // WHY: a workflow definition may import code that loads the server registry, so the registry and
  // each workflows.ts load here, on the first read, and not while the definition is still loading.
  const registry = await import("@/server-registry.generated");
  const loaders: readonly WorkflowsLoader[] = registry.moduleWorkflows;
  const features: readonly FeatureWorkflows[] = await Promise.all(
    loaders.map(async ({ module, value }) => ({
      module,
      value: (await value.load()).workflows,
    })),
  );
  assertOwners(features);
  const entries = features.flatMap(({ value }) => value);
  assertUnique(entries);
  return entries;
}
