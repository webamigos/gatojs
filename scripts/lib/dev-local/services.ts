export type ModuleState = {
  modules: Record<string, unknown>;
  projectModules?: Record<string, unknown>;
};

export function installedModules(state: ModuleState): string[] {
  return [
    ...Object.keys(state.modules),
    ...Object.keys(state.projectModules ?? {}),
  ];
}

export function servicesFor(
  modules: string[],
  env: Record<string, string | undefined>,
): string[] {
  const services = ["db", "mail"];
  if (modules.includes("jobs")) {
    services.push("redis");
  }
  if (modules.includes("uploads") && env.STORAGE_PROVIDER === "s3") {
    services.push("minio", "minio-init");
  }
  return services;
}

export function hasWorker(modules: string[]): boolean {
  return modules.includes("jobs");
}
