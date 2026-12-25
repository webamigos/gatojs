import { project } from "@/shared/config/project";
import { integrationDatabaseUrl } from "./database-url";
import { localServicePorts } from "../service-ports";

Object.assign(process.env, {
  DATABASE_URL: integrationDatabaseUrl(),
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
  REDIS_URL: process.env.INTEGRATION_REDIS_URL ?? "redis://localhost:6379",
});

process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "silent";
