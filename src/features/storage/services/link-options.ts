import type {
  ReadLinkOptions,
  StorageLink,
  WriteLinkOptions,
} from "../contracts/storage.types";
import { StorageLinkError } from "./storage-errors";

const DEFAULT_LIFETIME_SECONDS = 900;
const MAX_LIFETIME_SECONDS = 21600;
const CONTENT_TYPE =
  /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?:; ?[\w!#$&^.+-]+=[\w!#$&^.+-]+)*$/;

export type LinkLifetime = {
  issuedAt: number;
  expiresInSeconds: number;
  expiresAt: number;
};

export function currentUnixSecond(): number {
  return Math.floor(Date.now() / 1000);
}

export function dateOfUnixSecond(second: number): Date {
  return new Date(second * 1000);
}

function isPositiveWhole(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

export function linkLifetime({
  expiresInSeconds = DEFAULT_LIFETIME_SECONDS,
}: ReadLinkOptions): LinkLifetime {
  if (
    !isPositiveWhole(expiresInSeconds) ||
    expiresInSeconds > MAX_LIFETIME_SECONDS
  ) {
    throw new StorageLinkError();
  }
  const issuedAt = currentUnixSecond();
  return {
    issuedAt,
    expiresInSeconds,
    expiresAt: issuedAt + expiresInSeconds,
  };
}

export function writeLinkLifetime(options: WriteLinkOptions): LinkLifetime {
  if (
    !isPositiveWhole(options.maxBytes) ||
    !CONTENT_TYPE.test(options.contentType)
  ) {
    throw new StorageLinkError();
  }
  return linkLifetime(options);
}

export function readLinkTo(
  url: string,
  { expiresAt }: LinkLifetime,
): StorageLink {
  return {
    method: "GET",
    url,
    headers: {},
    expiresAt: dateOfUnixSecond(expiresAt).toISOString(),
  };
}

export function writeLinkTo(
  url: string,
  { expiresAt }: LinkLifetime,
  contentType: string,
): StorageLink {
  return {
    method: "PUT",
    url,
    headers: { "Content-Type": contentType, "If-None-Match": "*" },
    expiresAt: dateOfUnixSecond(expiresAt).toISOString(),
  };
}
