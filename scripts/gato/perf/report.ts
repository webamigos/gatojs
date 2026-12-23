export interface PageMeasurement {
  page: string;
  freshStatements: number;
  expiredStatements: number;
  htmlBytes: number;
  gzipBytes: number;
  ttfbP50Ms: number;
  ttfbP95Ms: number;
}

export function percentile(values: number[], percent: number): number {
  const sorted = values.toSorted((left, right) => left - right);
  const value = sorted[Math.ceil((percent / 100) * sorted.length) - 1];
  if (value === undefined) {
    throw new Error("No measurements");
  }
  return value;
}

export function kilobytes(bytes: number): string {
  const amount = (bytes / 1024).toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${amount} KB`;
}

function milliseconds(value: number): string {
  return `${Math.round(value).toLocaleString("en-US")} ms`;
}

export function pagesTable(rows: PageMeasurement[]): string {
  return [
    "| Page | SQL, fresh | SQL, expired | HTML | HTML, gzip | TTFB p50 | TTFB p95 |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...rows.map((row) =>
      [
        "",
        row.page,
        row.freshStatements,
        row.expiredStatements,
        kilobytes(row.htmlBytes),
        kilobytes(row.gzipBytes),
        milliseconds(row.ttfbP50Ms),
        milliseconds(row.ttfbP95Ms),
        "",
      ]
        .join(" | ")
        .trim(),
    ),
  ].join("\n");
}
