const DECIMAL = /^-?\d+(?:\.\d+)?$/;

export interface DecimalParts {
  sign: "" | "-";
  integer: string;
  fraction: string;
}

export function isDecimal(value: string): boolean {
  return DECIMAL.test(value);
}

export function assertDecimal(value: string): void {
  if (!isDecimal(value)) {
    throw new RangeError(`Not a decimal text: ${JSON.stringify(value)}`);
  }
}

export function decimalParts(value: string): DecimalParts {
  const [integer, fraction = ""] = value.replace("-", "").split(".");
  const parts = {
    integer: integer.replace(/^0+/, "") || "0",
    fraction: fraction.replace(/0+$/, ""),
  };
  const isZero = parts.integer === "0" && parts.fraction === "";
  return { ...parts, sign: value.startsWith("-") && !isZero ? "-" : "" };
}

export function normalizeDecimal(value: string): string {
  const { sign, integer, fraction } = decimalParts(value);
  return `${sign}${integer}${fraction && `.${fraction}`}`;
}

export function fractionLength(value: string): number {
  return decimalParts(value).fraction.length;
}

export function scaledToInteger(value: string, fractionDigits: number): bigint {
  const { sign, integer, fraction } = decimalParts(value);
  return BigInt(`${sign}${integer}${fraction.padEnd(fractionDigits, "0")}`);
}

export function compareDecimals(left: string, right: string): -1 | 0 | 1 {
  assertDecimal(left);
  assertDecimal(right);
  const fractionDigits = Math.max(fractionLength(left), fractionLength(right));
  const difference =
    scaledToInteger(left, fractionDigits) -
    scaledToInteger(right, fractionDigits);
  if (difference < 0) {
    return -1;
  }
  return difference > 0 ? 1 : 0;
}
