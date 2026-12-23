// @vitest-environment node
import path from "node:path";
import { ESLint } from "eslint";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");
const filePath = path.join(repoRoot, "src/shared/components/app-sidebar.tsx");
const EJECTED_SIDEBAR = `"use client";

import { DynamicIcon, type IconName } from "lucide-react/dynamic";
import type { NavEntry } from "@/shared/lib/modules/nav";

export function NavIcon({ entry }: { entry: NavEntry }) {
  return (
    <DynamicIcon
      name={entry.icon as IconName}
      className="h-4 w-4 shrink-0"
      fallback={() => <span className="h-4 w-4 shrink-0" />}
    />
  );
}
`;

function typeErrors(): string[] {
  const { config } = ts.readConfigFile(
    path.join(repoRoot, "tsconfig.json"),
    ts.sys.readFile,
  );
  const { options } = ts.convertCompilerOptionsFromJson(
    config.compilerOptions,
    repoRoot,
  );
  const compilerOptions = { ...options, incremental: false, noEmit: true };
  const host = ts.createCompilerHost(compilerOptions);
  const readFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target) =>
    path.resolve(name) === filePath
      ? ts.createSourceFile(name, EJECTED_SIDEBAR, target, true)
      : readFile(name, target);
  const program = ts.createProgram([filePath], compilerOptions, host);
  const source = program.getSourceFile(filePath);
  return [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ].map((entry) => ts.flattenDiagnosticMessageText(entry.messageText, "\n"));
}

describe("an ejected app-sidebar.tsx that still uses DynamicIcon", () => {
  it("passes the type check", () => {
    expect(typeErrors()).toEqual([]);
  }, 60_000);

  it("passes the lint rules GatoJS ships", async () => {
    const [result] = await new ESLint({ cwd: repoRoot }).lintText(
      EJECTED_SIDEBAR,
      { filePath },
    );
    expect(result.messages).toEqual([]);
  }, 60_000);
});
