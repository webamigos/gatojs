import { afterEach } from "vitest";
import { FeatureFlagError } from "./define-flag";
import { registeredFlags } from "./registry";
import { replaceTestValues, type TestValues } from "./services/test-values";

replaceTestValues({});

afterEach(() => {
  replaceTestValues({});
});

export function setFlagsForTest(values: TestValues): void {
  const keys = new Set(registeredFlags().map(({ key }) => key));
  const unknown = Object.keys(values).find((key) => !keys.has(key));
  if (unknown !== undefined) {
    throw new FeatureFlagError(`no flag has the key ${unknown}`);
  }
  replaceTestValues({ ...values });
}
