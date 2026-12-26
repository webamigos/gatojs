import { lstatSync } from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

const VOLUMES = "volumes";

const DATA_FOLDERS = ["postgres", "redis", "minio", "uploads"].map(
  (name) => `${VOLUMES}/${name}`,
);

const DENIED_CODES = ["EACCES", "EPERM"];

function isExistingFolder(root: string, path: string): boolean {
  const stats = lstatSync(join(root, path), { throwIfNoEntry: false });
  if (stats === undefined) {
    return false;
  }
  if (!stats.isDirectory()) {
    throw new Error(
      `${path} is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.`,
    );
  }
  return true;
}

export function localDataFolders(root: string): string[] {
  if (!isExistingFolder(root, VOLUMES)) {
    return [];
  }
  return DATA_FOLDERS.filter((folder) => isExistingFolder(root, folder));
}

function isDenied(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    DENIED_CODES.includes(String(error.code))
  );
}

// WHY: the folders stay, so they keep their owner and mode: when root owns
// `volumes`, the app could not create `volumes/uploads` again.
async function emptyFolder(path: string): Promise<void> {
  for (const entry of await readdir(path)) {
    await rm(join(path, entry), { recursive: true, force: true });
  }
}

export async function emptyFolders(
  root: string,
  folders: string[],
): Promise<"emptied" | "denied"> {
  try {
    for (const folder of folders) {
      await emptyFolder(join(root, folder));
    }
    return "emptied";
  } catch (error) {
    if (isDenied(error)) {
      return "denied";
    }
    throw error;
  }
}
