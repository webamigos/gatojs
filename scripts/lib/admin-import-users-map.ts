import { randomUUID } from "node:crypto";
import { rename, rm, stat, writeFile } from "node:fs/promises";
import { ImportCommandError } from "./import-command";

const ONLY_THE_OWNER_READS = 0o600;

export interface MapFile {
  save(users: Record<string, string>): Promise<void>;
  discard(): Promise<void>;
}

async function isDirectory(file: string): Promise<boolean> {
  const found = await stat(file).catch(() => null);
  return found?.isDirectory() === true;
}

function cannotWrite(): ImportCommandError {
  return new ImportCommandError(
    "--map must name a file in a folder that exists and can be written. Nobody was imported.",
  );
}

// WHY: the draft proves that the folder can be written before anybody is created, and the older
// file stays complete until the new one takes its place with the narrow rights.
export async function openMapFile(file: string): Promise<MapFile> {
  if (await isDirectory(file)) {
    throw cannotWrite();
  }
  const draft = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(draft, "", { mode: ONLY_THE_OWNER_READS, flag: "wx" });
  } catch {
    throw cannotWrite();
  }
  return {
    save: async (users) => {
      try {
        await writeFile(draft, `${JSON.stringify(users, null, 2)}\n`);
        await rename(draft, file);
      } catch {
        throw new ImportCommandError(
          "The people are saved, but the file of --map could not be written. Run the same command again: it skips the saved people and writes the file.",
        );
      }
    },
    discard: () => rm(draft, { force: true }),
  };
}
