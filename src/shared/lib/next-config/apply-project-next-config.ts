import type { NextConfig } from "next";

type HeaderEntry = Awaited<
  ReturnType<NonNullable<NextConfig["headers"]>>
>[number];

export type ProjectNextConfig = (
  config: NextConfig,
  context: { phase: string },
) => NextConfig;

const PROJECT_HOOK_FILE = "src/gato.next.ts";

export class ProjectNextConfigError extends Error {
  name = "ProjectNextConfigError";

  constructor(problem: string) {
    super(`${PROJECT_HOOK_FILE}: ${problem}`);
  }
}

function assertStandaloneOutput(config: NextConfig): void {
  if (config.output !== "standalone") {
    throw new ProjectNextConfigError('output must stay "standalone"');
  }
}

function assertServerExternalPackages(
  config: NextConfig,
  required: readonly string[],
): void {
  const kept = config.serverExternalPackages ?? [];
  if (!required.every((name) => kept.includes(name))) {
    throw new ProjectNextConfigError(
      `serverExternalPackages must keep ${required.join(", ")}`,
    );
  }
}

function headersWithGatoFirst(
  gatoHeaders: NextConfig["headers"],
  projectHeaders: NextConfig["headers"],
): NonNullable<NextConfig["headers"]> {
  return async () => {
    const gatoEntries: HeaderEntry[] = (await gatoHeaders?.()) ?? [];
    const gatoKeys = new Set(gatoEntries.map((entry) => JSON.stringify(entry)));
    const projectEntries: HeaderEntry[] = (await projectHeaders?.()) ?? [];
    return [
      ...gatoEntries,
      ...projectEntries.filter((entry) => !gatoKeys.has(JSON.stringify(entry))),
    ];
  };
}

function ignoredRequests(logging: NextConfig["logging"]): RegExp[] {
  const requests = logging ? logging.incomingRequests : undefined;
  return typeof requests === "object" ? (requests.ignore ?? []) : [];
}

function loggingWithGatoIgnored(
  gatoLogging: NextConfig["logging"],
  projectLogging: NextConfig["logging"],
): NextConfig["logging"] {
  const gatoIgnored = ignoredRequests(gatoLogging);
  if (
    gatoIgnored.length === 0 ||
    projectLogging === false ||
    projectLogging?.incomingRequests === false
  ) {
    return projectLogging;
  }
  const ignore = new Set([...gatoIgnored, ...ignoredRequests(projectLogging)]);
  return { ...projectLogging, incomingRequests: { ignore: [...ignore] } };
}

export function applyProjectNextConfig(
  gato: NextConfig,
  project: ProjectNextConfig,
  phase: string,
): NextConfig {
  const result = project({ ...gato }, { phase });
  assertStandaloneOutput(result);
  assertServerExternalPackages(result, gato.serverExternalPackages ?? []);
  return {
    ...result,
    headers: headersWithGatoFirst(gato.headers, result.headers),
    logging: loggingWithGatoIgnored(gato.logging, result.logging),
  };
}
