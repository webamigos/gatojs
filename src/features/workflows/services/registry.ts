import type { RegisteredWorkflow } from "../register";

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
  // WHY: the server registry imports workflows.ts, so it is loaded lazily to keep the import cycle out.
  const registry = await import("@/server-registry.generated");
  const features: readonly FeatureWorkflows[] = registry.moduleWorkflows;
  assertOwners(features);
  const entries = features.flatMap(({ value }) => value);
  assertUnique(entries);
  return entries;
}
