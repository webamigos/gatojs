import "@testing-library/jest-dom/vitest";
import dotenv from "dotenv";
import { installGatoRegistries } from "./src/test/gato-registries";
import { hideProjectEnvFromGatoTest } from "./src/test/project-env";
import "./src/test/wait-for-limit";

dotenv.config({ path: [".env.local", ".env"], quiet: true });

hideProjectEnvFromGatoTest();

installGatoRegistries();

process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? "silent";

// WHY: @fast-check/vitest puts the seed in each property test's name and Stryker picks a mutant's tests by
// the names from its dry run, so a seed drawn anew in every Stryker process would keep property tests from running.
if (process.env.STRYKER_MUTATOR_WORKER !== undefined) {
  const { fc } = await import("@fast-check/vitest");
  fc.configureGlobal({ seed: 42 });
}
