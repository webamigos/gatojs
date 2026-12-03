import { closeSync, openSync, readSync } from "node:fs";
import path from "node:path";
import type { Metafile } from "esbuild";

const SCRIPT_FILE = /\.(?:[cm]?[jt]sx?)$/;
const HEAD_BYTES = 1024;
const LEADING_COMMENTS = String.raw`(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)*`;
const USE_CLIENT = new RegExp(`^${LEADING_COMMENTS}["']use client["']`);

function readHead(file: string): string {
  const descriptor = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    const bytesRead = readSync(descriptor, buffer, 0, HEAD_BYTES, 0);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    closeSync(descriptor);
  }
}

export function findUseClientFiles(
  metafile: Metafile,
  root: string,
): Set<string> {
  const flagged = new Set<string>();
  for (const input of Object.keys(metafile.inputs)) {
    if (
      SCRIPT_FILE.test(input) &&
      USE_CLIENT.test(readHead(path.join(root, input)))
    ) {
      flagged.add(input);
    }
  }
  return flagged;
}
