import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { format } from "prettier";
import { z } from "zod";
import {
  breakingChanges,
  describeBreakingChange,
  type WebhookSchemaSnapshot,
} from "@/shared/lib/events/webhook-schemas";

export interface WebhookSchemaFilesInput {
  root: string;
  current: WebhookSchemaSnapshot;
  env: Readonly<Record<string, string | undefined>>;
}

interface SchemaFile {
  file: string;
  stored: WebhookSchemaSnapshot | null;
  next: WebhookSchemaSnapshot;
}

const GATO_FILE = "webhook-schemas.gato.json";
const PROJECT_FILE = "webhook-schemas.project.json";
const STATE_FILE = ".gato/state.json";
const FEATURE_GLOB = /^src\/features\/([^/*]+)\/\*\*$/;

const WRITE_IN_CI =
  "WEBHOOK_SCHEMAS_WRITE is set in CI; write the webhook schemas locally and commit them";
const WRITE_HINT =
  "webhook schemas changed additively; run WEBHOOK_SCHEMAS_WRITE=1 npm test -- webhook-schemas-contract";

const snapshotSchema = z.record(z.string(), z.unknown());

const stateSchema = z.object({
  projectModules: z
    .record(
      z.string(),
      z.object({
        manifest: z.object({ files: z.array(z.string()).default([]) }),
      }),
    )
    .default({}),
});

async function readJson<T>(
  root: string,
  file: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const text = await readFile(path.join(root, file), "utf8");
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    throw new Error(`Invalid ${file}`, { cause: error });
  }
}

async function readSnapshot(
  root: string,
  file: string,
): Promise<WebhookSchemaSnapshot | null> {
  return existsSync(path.join(root, file))
    ? readJson(root, file, snapshotSchema)
    : null;
}

async function readProjectFeatures(root: string): Promise<ReadonlySet<string>> {
  const { projectModules } = await readJson(root, STATE_FILE, stateSchema);
  return new Set(
    Object.entries(projectModules).flatMap(([name, { manifest }]) => [
      name,
      ...manifest.files.flatMap((glob) => FEATURE_GLOB.exec(glob)?.[1] ?? []),
    ]),
  );
}

function featureOf(event: string): string {
  return event.split(".")[0];
}

function pickEvents(
  snapshot: WebhookSchemaSnapshot,
  accepts: (event: string) => boolean,
): WebhookSchemaSnapshot {
  return Object.fromEntries(
    Object.entries(snapshot).filter(([event]) => accepts(event)),
  );
}

function sortEvents(snapshot: WebhookSchemaSnapshot): WebhookSchemaSnapshot {
  return Object.fromEntries(
    Object.keys(snapshot)
      .sort()
      .map((event) => [event, snapshot[event]]),
  );
}

async function writeSnapshot(
  root: string,
  { file, next }: SchemaFile,
): Promise<void> {
  const text = await format(JSON.stringify(sortEvents(next), null, 2), {
    parser: "json",
  });
  await writeFile(path.join(root, file), text);
}

export async function checkWebhookSchemaFiles({
  root,
  current: snapshot,
  env,
}: WebhookSchemaFilesInput): Promise<string[]> {
  const writes = env.WEBHOOK_SCHEMAS_WRITE === "1";
  if (writes && env.CI) {
    return [WRITE_IN_CI];
  }

  const current = snapshotSchema.parse(JSON.parse(JSON.stringify(snapshot)));
  const projectFeatures = await readProjectFeatures(root);
  const isProjectEvent = (event: string) =>
    projectFeatures.has(featureOf(event));
  const isInstalled = (event: string) =>
    existsSync(path.join(root, "src/features", featureOf(event)));

  const storedGato = await readSnapshot(root, GATO_FILE);
  const storedProject = (await readSnapshot(root, PROJECT_FILE)) ?? {};

  const problems = [storedGato ?? {}, storedProject].flatMap((stored) =>
    breakingChanges(pickEvents(stored, isInstalled), current),
  );
  if (problems.length > 0) {
    return [...new Set(problems.map(describeBreakingChange))];
  }

  const nextFor = (
    stored: WebhookSchemaSnapshot,
    owns: (event: string) => boolean,
  ): WebhookSchemaSnapshot => ({
    ...pickEvents(stored, (event) => !isInstalled(event)),
    ...pickEvents(current, owns),
  });
  const files: SchemaFile[] = [
    {
      file: GATO_FILE,
      stored: storedGato,
      next: nextFor(storedGato ?? {}, (event) => !isProjectEvent(event)),
    },
    {
      file: PROJECT_FILE,
      stored: storedProject,
      next: nextFor(storedProject, isProjectEvent),
    },
  ];
  const outdated = files.filter(
    ({ stored, next }) => !isDeepStrictEqual(stored, next),
  );
  if (!writes) {
    return outdated.length > 0 ? [WRITE_HINT] : [];
  }
  for (const file of outdated) {
    await writeSnapshot(root, file);
  }
  return [];
}
