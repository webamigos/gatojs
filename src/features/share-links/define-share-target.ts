export interface ShareTarget {
  readonly key: string;
  readonly label: Readonly<Record<string, string>>;
  readonly permission: string;
  readonly path: (token: string) => string;
}

const TARGET_KEY =
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*\.[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SAMPLE_TOKEN = "token";

export class ShareLinkError extends Error {
  name = "ShareLinkError";
}

export function featureOf(key: string): string {
  return key.slice(0, key.indexOf("."));
}

export function defineShareTarget(target: ShareTarget): ShareTarget {
  const { key, permission, path } = target;
  if (!TARGET_KEY.test(key)) {
    throw new ShareLinkError(
      `The key of a share target must be "<feature>.<name>" in kebab-case: ${key}`,
    );
  }
  if (permission.trim() === "") {
    throw new ShareLinkError(
      `The share target ${key} needs the permission to see and close its links`,
    );
  }
  const sample = path(SAMPLE_TOKEN);
  if (!sample.startsWith("/shared/") || !sample.endsWith(`/${SAMPLE_TOKEN}`)) {
    throw new ShareLinkError(
      `The path of the share target ${key} must start with /shared/ and end with the token: ${sample}`,
    );
  }
  return Object.freeze({ ...target });
}
