export const REGION_PREFIXES = ["wa", "gato"] as const;

export type RegionPrefix = (typeof REGION_PREFIXES)[number];

function hasMarker(lines: string[], prefix: RegionPrefix, marker: string) {
  return lines.some(
    (line) =>
      line.includes(`${prefix}:${marker}:start`) ||
      line.includes(`${prefix}:${marker}:end`),
  );
}

export function regionPrefix(
  content: string,
  file: string,
  marker: string,
): RegionPrefix | null {
  const lines = content.split(/\r?\n/);
  const used = REGION_PREFIXES.filter((prefix) =>
    hasMarker(lines, prefix, marker),
  );
  if (used.length > 1) {
    throw new Error(`region ${marker} in ${file} mixes wa: and gato: markers`);
  }
  return used[0] ?? null;
}

export function replaceRegion(
  content: string,
  file: string,
  marker: string,
  body: string,
): string {
  const prefix = regionPrefix(content, file, marker) ?? "wa";
  const region = `${prefix}:${marker}`;
  const startToken = `${region}:start`;
  const endToken = `${region}:end`;
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const starts = indicesOf(lines, startToken);
  const ends = indicesOf(lines, endToken);
  const [start] = starts;
  const [end] = ends;
  if (
    starts.length !== 1 ||
    ends.length !== 1 ||
    start === undefined ||
    end === undefined ||
    end <= start
  ) {
    throw new Error(`${file}: malformed region ${region}`);
  }
  const bodyLines =
    body === ""
      ? []
      : body.split(/\r?\n/).map((line) => line.replace(/\r$/, ""));
  if (
    bodyLines.some(
      (line) => line.includes(startToken) || line.includes(endToken),
    )
  ) {
    throw new Error(
      `${file}: content of region ${region} contains a region marker`,
    );
  }
  return [...lines.slice(0, start + 1), ...bodyLines, ...lines.slice(end)].join(
    eol,
  );
}

function indicesOf(lines: string[], token: string): number[] {
  const found: number[] = [];
  lines.forEach((line, index) => {
    if (line.includes(token)) {
      found.push(index);
    }
  });
  return found;
}
