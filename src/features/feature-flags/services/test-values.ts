const TEST_VALUES_KEY = Symbol.for("gatojs.feature-flags.test-values");

export type TestValues = Partial<Record<string, boolean>>;

type GlobalWithTestValues = typeof globalThis & {
  [TEST_VALUES_KEY]?: TestValues;
};

export function testValues(): TestValues | undefined {
  return (globalThis as GlobalWithTestValues)[TEST_VALUES_KEY];
}

export function replaceTestValues(values: TestValues): void {
  (globalThis as GlobalWithTestValues)[TEST_VALUES_KEY] = values;
}
