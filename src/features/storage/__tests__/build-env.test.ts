// @vitest-environment node
import { checkBuildEnv, type EnvSource } from "@gatojs/env";
import { describe, expect, it } from "vitest";
import { envSchema } from "../env";

const productionOnRailway: EnvSource = {
  NODE_ENV: "production",
  DATABASE_URL: "postgresql://localhost:5432/app",
  BETTER_AUTH_SECRET: "k".repeat(40),
  APP_URL: "https://app.example.com",
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  SMTP_URL: "smtp://mail.internal:587",
  RAILWAY_ENVIRONMENT_ID: "e1",
  STORAGE_PROVIDER: "local",
};

describe("storage variables checked during the build", () => {
  it("a Railway volume that is not attached yet is missing, although STORAGE_PROVIDER is set", () => {
    expect(checkBuildEnv(productionOnRailway, [envSchema])).toStrictEqual({
      invalid: [],
      missing: [
        {
          name: "STORAGE_PROVIDER",
          message:
            "on Railway without a volume, files are lost on redeploy: attach a volume or set STORAGE_PROVIDER=s3",
        },
      ],
    });
  });

  it("a path outside the volume is invalid", () => {
    expect(
      checkBuildEnv(
        {
          ...productionOnRailway,
          RAILWAY_VOLUME_MOUNT_PATH: "/data",
          STORAGE_LOCAL_PATH: "/database",
        },
        [envSchema],
      ),
    ).toStrictEqual({
      invalid: [
        {
          name: "STORAGE_LOCAL_PATH",
          message:
            "must be inside the Railway volume (RAILWAY_VOLUME_MOUNT_PATH)",
        },
      ],
      missing: [],
    });
  });
});
