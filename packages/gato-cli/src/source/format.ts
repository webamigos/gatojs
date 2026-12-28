export const SUPPORTED_GATO_FORMATS: readonly number[] = [
  13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28,
];

export const SUPPORTED_BASE_FORMATS: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
  23, 24, 25, 26, 27, 28,
];

export const SUPPORTED_LEGACY_STATE_FORMATS: readonly number[] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
];

export function assertSupportedGatoFormat(
  format: number,
  supported: readonly number[] = SUPPORTED_GATO_FORMATS,
): void {
  if (!supported.includes(format)) {
    throw new Error(
      `This project uses GatoJS format ${format}; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>`,
    );
  }
}
