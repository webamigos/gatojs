export const SUPPORTED_GATO_FORMATS: readonly number[] = [
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
];

export function gatoFormatOf(gatoJson: unknown): number | null {
  if (typeof gatoJson !== "object" || gatoJson === null) {
    return null;
  }
  const format = (gatoJson as { gatoFormat?: unknown }).gatoFormat;
  return Number.isInteger(format) ? (format as number) : null;
}

export function formatRefusal(input: {
  gatoVersion: string | null;
  format: number;
  packageVersion: string;
  target: string;
}): string | null {
  if (SUPPORTED_GATO_FORMATS.includes(input.format)) {
    return null;
  }
  const subject =
    input.gatoVersion === null
      ? "This GatoJS source"
      : `GatoJS v${input.gatoVersion}`;
  return `${subject} needs a newer create-gato-app (you are running ${input.packageVersion}). Run: npx create-gato-app@latest ${input.target}`;
}
