import { project } from "@/shared/config/project";
import { integrationDatabaseUrl } from "./database-url";
import { integrationRedisUrl } from "./redis-url";
import { readRunSize, workerDatabaseUrl, workerRedisUrl } from "./workers";
import { localServicePorts } from "../service-ports";
import "../wait-for-limit";

const worker = Number(process.env.VITEST_POOL_ID ?? 1);
const { workers, redisDatabases } = readRunSize(process.env);

if (process.env.INTEGRATION_RUN_WORKERS !== undefined && worker > workers) {
  throw new Error(
    `Test process ${worker} has no database: the run was prepared for ${workers}. Set INTEGRATION_WORKERS to change the number of processes.`,
  );
}

// WHY: this file can run again in the same process, after INTEGRATION_DATABASE_URL and
// INTEGRATION_REDIS_URL were replaced, so the addresses of the run are kept under other names.
const runDatabaseUrl =
  process.env.INTEGRATION_RUN_DATABASE_URL ?? integrationDatabaseUrl();
const runRedisUrl =
  process.env.INTEGRATION_RUN_REDIS_URL ?? process.env.INTEGRATION_REDIS_URL;

const databaseUrl = workerDatabaseUrl(runDatabaseUrl, worker);
const redisUrl = workerRedisUrl({
  redisUrl: integrationRedisUrl({ INTEGRATION_REDIS_URL: runRedisUrl }),
  worker,
  workers,
  databases: redisDatabases,
});

Object.assign(process.env, {
  INTEGRATION_RUN_DATABASE_URL: runDatabaseUrl,
  INTEGRATION_DATABASE_URL: databaseUrl,
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  BETTER_AUTH_SECRET: "integration-secret-".padEnd(48, "x"),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Test <noreply@example.com>",
  API_KEY_PEPPER: "integration-pepper-".padEnd(48, "x"),
  ENCRYPTION_MASTER_KEY: "1f".repeat(32),
  STORAGE_PROVIDER: "s3",
  S3_ENDPOINT:
    process.env.INTEGRATION_S3_ENDPOINT ??
    `http://localhost:${localServicePorts().minio}`,
  S3_ACCESS_KEY_ID: "minioadmin",
  S3_SECRET_ACCESS_KEY: "minioadmin",
  S3_BUCKET: process.env.INTEGRATION_S3_BUCKET ?? `${project.slug}-uploads`,
  S3_FORCE_PATH_STYLE: "true",
  MULTI_ORG: "false",
  AUTH_PUBLIC_SIGNUP: "false",
});

if (runRedisUrl) {
  Object.assign(process.env, {
    INTEGRATION_RUN_REDIS_URL: runRedisUrl,
    INTEGRATION_REDIS_URL: redisUrl,
  });
}

process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "silent";
