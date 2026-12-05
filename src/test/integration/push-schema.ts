import { spawnSync } from "node:child_process";
import { assertTestDatabase } from "./database-url";

export type SchemaPushRunner = (
  file: string,
  args: string[],
  options: {
    env: NodeJS.ProcessEnv;
    stdio: "pipe";
    encoding: "utf8";
  },
) => {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
};

export function pushSchema(
  databaseUrl: string,
  runner: SchemaPushRunner = spawnSync,
): void {
  const name = assertTestDatabase(databaseUrl);
  const result = runner("npx", ["prisma", "db", "push"], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
    encoding: "utf8",
  });
  if (result.status !== 0) {
    const spawnError =
      result.error === undefined ? "" : `\n${result.error.message}`;
    throw new Error(
      `prisma db push failed for ${name} (exit ${result.status}):\n${result.stdout}\n${result.stderr}${spawnError}`,
    );
  }
}
