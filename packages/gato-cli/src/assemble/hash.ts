import { createHash } from "node:crypto";
import type { SourceConfig } from "../source/config.js";
import { REGION_FILES } from "../generate/targets.js";

const REGION_START = /(wa|gato):([^:\s]+):start/;

export function stripRegions(content: string): string {
  const lines = content.split("\n");
  const kept: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] as string;
    kept.push(line);
    index += 1;
    const match = REGION_START.exec(line);
    if (match === null) {
      continue;
    }
    const endToken = `${match[1]}:${match[2]}:end`;
    const end = lines.findIndex(
      (candidate, position) =>
        position >= index && candidate.includes(endToken),
    );
    if (end === -1) {
      continue;
    }
    kept.push(lines[end] as string);
    index = end + 1;
  }
  return kept.join("\n");
}

function sha256(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function contentHash(file: string, content: Buffer): string {
  if (REGION_FILES.includes(file)) {
    return sha256(stripRegions(content.toString("utf8")));
  }
  return sha256(content);
}

export function fileHash(
  file: string,
  content: Buffer,
  config: Pick<SourceConfig, "managedFiles" | "seedFiles">,
): string {
  if (config.managedFiles.includes(file)) {
    return "managed";
  }
  if (config.seedFiles.includes(file)) {
    return "seed";
  }
  return contentHash(file, content);
}
