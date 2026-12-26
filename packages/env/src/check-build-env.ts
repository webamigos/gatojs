import type { z } from "zod";
import {
  safeParseEnv,
  uniqueIssues,
  type EnvCheckOptions,
  type EnvIssue,
  type EnvSource,
} from "./check-env";
import { isSet } from "./rules";

export interface BuildEnvFindings {
  invalid: EnvIssue[];
  missing: EnvIssue[];
}

function comesFromUnsetVariable(
  issue: z.core.$ZodIssue,
  source: EnvSource,
): boolean {
  const marked: unknown =
    issue.code === "custom" ? issue.params?.missing : undefined;
  if (Array.isArray(marked)) {
    return marked.length > 0;
  }
  const [name] = issue.path;
  return name !== undefined && !isSet(source[String(name)]);
}

export function checkBuildEnv(
  source: EnvSource,
  moduleSchemas: readonly z.ZodType[],
  options: EnvCheckOptions = {},
): BuildEnvFindings {
  const result = safeParseEnv(source, moduleSchemas, options);
  const issues = result.success ? [] : result.issues;
  return {
    invalid: uniqueIssues(
      issues.filter((issue) => !comesFromUnsetVariable(issue, source)),
    ),
    missing: uniqueIssues(
      issues.filter((issue) => comesFromUnsetVariable(issue, source)),
    ),
  };
}

export function formatMissingEnvReport(issues: readonly EnvIssue[]): string {
  return [
    `Environment variables not set during the build (${issues.length}), checked again at startup:`,
    ...issues.map(({ name, message }) => `- ${name}: ${message}`),
  ].join("\n");
}
