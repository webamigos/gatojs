import { highestSemverTag } from "./source-version.js";

export const KIT_REPO = "webamigos/gatojs";

export type HttpResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  arrayBuffer(): Promise<ArrayBuffer>;
};

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<HttpResponse>;

const TAGS_PAGE_SIZE = 100;
const OFFLINE_HINT =
  "Check your connection, or pass --source <path> to a local GatoJS checkout.";

export class GitHubTokenRejectedError extends Error {
  name = "GitHubTokenRejectedError";
}

export function githubHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "User-Agent": "create-gato-app",
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function tagsUrl(page: number): string {
  return `https://api.github.com/repos/${KIT_REPO}/tags?per_page=${TAGS_PAGE_SIZE}&page=${page}`;
}

export function latestReleaseUrl(): string {
  return `https://api.github.com/repos/${KIT_REPO}/releases/latest`;
}

export function tarballUrl(version: string, token: string | null): string {
  return token === null
    ? `https://codeload.github.com/${KIT_REPO}/tar.gz/refs/tags/v${version}`
    : `https://api.github.com/repos/${KIT_REPO}/tarball/refs/tags/v${version}`;
}

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function resolveToken(input: {
  env: Record<string, string | undefined>;
  ghAuthToken: () => Promise<string | null>;
}): Promise<string | null> {
  const fromEnv =
    nonEmpty(input.env.GITHUB_TOKEN) ?? nonEmpty(input.env.GH_TOKEN);
  if (fromEnv !== null) {
    return fromEnv;
  }
  try {
    return nonEmpty(await input.ghAuthToken());
  } catch {
    return null;
  }
}

function httpErrorMessage(
  status: number,
  what: string,
  token: string | null,
): string {
  const prefix = `GitHub returned ${status} for ${what}.`;
  if (status === 404 && token === null) {
    return `${prefix} Either it does not exist, or the repository ${KIT_REPO} may be private: set GITHUB_TOKEN (or GH_TOKEN) to a token with access, or log in with "gh auth login".`;
  }
  if (status === 404) {
    return `${prefix} Check that the version exists and that your token can read ${KIT_REPO}.`;
  }
  if (status === 401) {
    return `${prefix} GitHub rejected the token: check GITHUB_TOKEN / GH_TOKEN or "gh auth status".`;
  }
  if ((status === 403 || status === 429) && token === null) {
    return `${prefix} This is a rate limit or missing access: set GITHUB_TOKEN (or GH_TOKEN) or log in with "gh auth login", wait for the limit to reset, or pass --source <path> to use a local GatoJS checkout.`;
  }
  if (status === 403 || status === 429) {
    return `${prefix} This is a rate limit or missing access: wait for the limit to reset, check that your token can read ${KIT_REPO}, or pass --source <path> to use a local GatoJS checkout.`;
  }
  return prefix;
}

function causeCodeOf(error: Error): string | null {
  const code = (error.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? code : null;
}

function networkDetail(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const code = causeCodeOf(error);
  return code === null ? error.message : `${error.message} (${code})`;
}

async function send(
  fetch: FetchLike,
  url: string,
  token: string | null,
  what: string,
): Promise<HttpResponse> {
  let response: HttpResponse;
  try {
    response = await fetch(url, { headers: githubHeaders(token) });
  } catch (error) {
    throw new Error(
      `Could not reach GitHub for ${what}: ${networkDetail(error)}. ${OFFLINE_HINT}`,
      { cause: error },
    );
  }
  if (response.status === 401 && token !== null) {
    throw new GitHubTokenRejectedError(
      httpErrorMessage(response.status, what, token),
    );
  }
  return response;
}

function assertOk(
  response: HttpResponse,
  what: string,
  token: string | null,
): void {
  if (!response.ok) {
    throw new Error(httpErrorMessage(response.status, what, token));
  }
}

async function request(
  fetch: FetchLike,
  url: string,
  token: string | null,
  what: string,
): Promise<HttpResponse> {
  const response = await send(fetch, url, token, what);
  assertOk(response, what, token);
  return response;
}

function tagNamesOf(page: unknown): string[] {
  if (!Array.isArray(page)) {
    throw new Error("GitHub returned an unexpected tag list");
  }
  return page.map((tag: unknown) => {
    const name = (tag as { name?: unknown } | null)?.name;
    if (typeof name !== "string") {
      throw new Error("GitHub returned an unexpected tag list");
    }
    return name;
  });
}

export async function fetchTagNames(input: {
  fetch: FetchLike;
  token: string | null;
}): Promise<string[]> {
  const names: string[] = [];
  for (let page = 1; ; page += 1) {
    const response = await request(
      input.fetch,
      tagsUrl(page),
      input.token,
      "the tag list",
    );
    const pageNames = tagNamesOf(await response.json());
    names.push(...pageNames);
    if (pageNames.length < TAGS_PAGE_SIZE) {
      return names;
    }
  }
}

function releaseTagOf(release: unknown): string | null {
  const tag = (release as { tag_name?: unknown } | null)?.tag_name;
  return typeof tag === "string" ? tag : null;
}

async function latestReleaseVersion(input: {
  fetch: FetchLike;
  token: string | null;
}): Promise<string | null> {
  const what = "the latest release";
  const response = await send(
    input.fetch,
    latestReleaseUrl(),
    input.token,
    what,
  );
  if (response.status === 404) {
    return null;
  }
  assertOk(response, what, input.token);
  const tag = releaseTagOf(await response.json());
  return tag === null ? null : highestSemverTag([tag]);
}

export async function resolveKitVersion(input: {
  requested: string | null;
  fetch: FetchLike;
  token: string | null;
}): Promise<string> {
  if (input.requested !== null) {
    return input.requested;
  }
  const released = await latestReleaseVersion(input);
  if (released !== null) {
    return released;
  }
  const highest = highestSemverTag(await fetchTagNames(input));
  if (highest === null) {
    throw new Error(
      `No v<x.y.z> tag found in ${KIT_REPO}; pass --gato-version <x.y.z> or --source <path>.`,
    );
  }
  return highest;
}

export async function fetchKitTarball(input: {
  fetch: FetchLike;
  token: string | null;
  version: string;
}): Promise<Uint8Array> {
  const response = await request(
    input.fetch,
    tarballUrl(input.version, input.token),
    input.token,
    `GatoJS v${input.version}`,
  );
  return new Uint8Array(await response.arrayBuffer());
}

export function packageJsonUrl(version: string): string {
  return `https://api.github.com/repos/${KIT_REPO}/contents/package.json?ref=v${version}`;
}

function decodedContent(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const { encoding, content } = payload as {
    encoding?: unknown;
    content?: unknown;
  };
  if (encoding !== "base64" || typeof content !== "string") {
    return null;
  }
  return Buffer.from(content.replace(/\s/g, ""), "base64").toString("utf8");
}

const UNREADABLE = Symbol("unreadable");

async function contentsJson(
  response: HttpResponse,
): Promise<unknown | typeof UNREADABLE> {
  let text: string | null;
  try {
    text = decodedContent(await response.json());
  } catch {
    return UNREADABLE;
  }
  if (text === null) {
    return UNREADABLE;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return UNREADABLE;
  }
}

async function fetchContentsJson(input: {
  fetch: FetchLike;
  token: string | null;
  url: string;
  what: string;
  unexpected: string;
}): Promise<unknown> {
  const response = await request(
    input.fetch,
    input.url,
    input.token,
    input.what,
  );
  const parsed = await contentsJson(response);
  if (parsed === UNREADABLE) {
    throw new Error(input.unexpected);
  }
  return parsed;
}

export async function fetchKitPackageJson(input: {
  fetch: FetchLike;
  token: string | null;
  version: string;
}): Promise<unknown> {
  return fetchContentsJson({
    fetch: input.fetch,
    token: input.token,
    url: packageJsonUrl(input.version),
    what: `package.json of GatoJS v${input.version}`,
    unexpected: `GitHub returned an unexpected package.json for GatoJS v${input.version}`,
  });
}

export function gatoJsonUrl(version: string): string {
  return `https://api.github.com/repos/${KIT_REPO}/contents/gato/gato.json?ref=v${version}`;
}

function gatoJsonWhat(version: string): string {
  return `gato/gato.json of GatoJS v${version}`;
}

export async function fetchKitGatoJsonIfReadable(input: {
  fetch: FetchLike;
  token: string | null;
  version: string;
}): Promise<unknown> {
  const what = gatoJsonWhat(input.version);
  const response = await send(
    input.fetch,
    gatoJsonUrl(input.version),
    input.token,
    what,
  );
  if (response.status === 404) {
    return null;
  }
  assertOk(response, what, input.token);
  const parsed = await contentsJson(response);
  return parsed === UNREADABLE ? null : parsed;
}
