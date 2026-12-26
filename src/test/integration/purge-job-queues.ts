import { execFile } from "node:child_process";
import { project } from "@/shared/config/project";
import { integrationRedisUrl } from "./redis-url";
import { type RunSize, workerRedisUrl } from "./workers";

function purge(redisUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      "npm",
      ["run", "--if-present", "jobs:purge", "--", "--yes"],
      {
        shell: process.platform === "win32",
        env: {
          ...process.env,
          TARGET_ENV: "test",
          JOBS_PREFIX: `${project.slug}_test`,
          REDIS_URL: redisUrl,
        },
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve();
          return;
        }
        reject(
          new Error(
            `The job queues were not purged:\n${stdout}\n${stderr}\n${error.message}`,
          ),
        );
      },
    );
  });
}

export async function purgeJobQueues(size: RunSize): Promise<void> {
  const redisUrl = integrationRedisUrl();
  const purges = Array.from({ length: size.workers }, (_, index) =>
    purge(
      workerRedisUrl({
        redisUrl,
        worker: index + 1,
        workers: size.workers,
        databases: size.redisDatabases,
      }),
    ),
  );
  const failed = (await Promise.allSettled(purges)).find(
    (result) => result.status === "rejected",
  );
  if (failed === undefined) {
    return;
  }
  if (process.env.INTEGRATION_REDIS_URL) {
    throw failed.reason;
  }
  process.stderr.write(
    "The job queues were not purged: INTEGRATION_REDIS_URL is not set and the default Redis did not answer.\n",
  );
}
