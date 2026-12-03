import { spawn } from "node:child_process";
import { rmSync, statSync } from "node:fs";
import path from "node:path";
import { build, context, type BuildResult, type Plugin } from "esbuild";
import { checkWorkerMetafile, formatBundleViolations } from "./bundle-check";
import { workerBuildOptions } from "./esbuild-options";
import { findUseClientFiles } from "./use-client-files";

const PRODUCTION_OUTFILE = path.join(".worker", "worker.mjs");
const DEVELOPMENT_OUTFILE = path.join(".worker", "dev", "worker.mjs");
const BYTES_PER_MEGABYTE = 1024 * 1024;

function violationsOf(result: BuildResult, root: string): string | undefined {
  if (result.metafile === undefined) {
    throw new Error("esbuild did not return a metafile");
  }
  const violations = checkWorkerMetafile(result.metafile, {
    useClientFiles: findUseClientFiles(result.metafile, root),
  });
  return violations.length === 0
    ? undefined
    : formatBundleViolations(violations);
}

function reportViolations(message: string): void {
  process.stderr.write(`${message}\n`);
}

async function buildOnce(root: string): Promise<number> {
  const outfile = path.join(root, PRODUCTION_OUTFILE);
  const result = await build(workerBuildOptions({ root, outfile }));
  const message = violationsOf(result, root);
  if (message !== undefined) {
    reportViolations(message);
    rmSync(outfile, { force: true });
    return 1;
  }
  const megabytes = statSync(outfile).size / BYTES_PER_MEGABYTE;
  process.stdout.write(
    `worker bundle: ${PRODUCTION_OUTFILE} ${megabytes.toFixed(1)} MB\n`,
  );
  return 0;
}

function checkOnRebuild(root: string): Plugin {
  return {
    name: "worker-bundle-check",
    setup(pluginBuild) {
      pluginBuild.onEnd((result) => {
        const message = violationsOf(result, root);
        if (message !== undefined) {
          reportViolations(message);
        }
      });
    },
  };
}

async function buildAndRunOnChange(root: string): Promise<number> {
  const outfile = path.join(root, DEVELOPMENT_OUTFILE);
  const options = workerBuildOptions({ root, outfile });
  const watching = await context({
    ...options,
    plugins: [...(options.plugins ?? []), checkOnRebuild(root)],
  });
  await watching.rebuild();
  await watching.watch();
  const child = spawn(
    process.execPath,
    ["--watch", "--env-file-if-exists=.env", outfile],
    { stdio: "inherit", cwd: root },
  );
  const stop = () => {
    child.kill("SIGTERM");
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  const exitCode = await new Promise<number>((resolve) => {
    child.once("exit", (code) => resolve(code ?? 0));
  });
  await watching.dispose();
  return exitCode;
}

async function main(): Promise<number> {
  const root = process.cwd();
  return process.argv.includes("--dev")
    ? buildAndRunOnChange(root)
    : buildOnce(root);
}

main().then(
  (exitCode) => process.exit(exitCode),
  (error: unknown) => {
    process.stderr.write(
      `worker build failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exit(1);
  },
);
