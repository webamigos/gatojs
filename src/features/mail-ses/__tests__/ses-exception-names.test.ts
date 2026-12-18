// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifySesError } from "../services/ses-transport";

const SDK_EXCEPTIONS = [
  ["TooManyRequestsException", false],
  ["LimitExceededException", false],
  ["MessageRejected", true],
  ["MailFromDomainNotVerifiedException", true],
  ["AccountSuspendedException", true],
  ["SendingPausedException", true],
  ["BadRequestException", true],
  ["NotFoundException", true],
] as const;

describe("SES exception names against the installed @aws-sdk/client-sesv2", () => {
  it.each(SDK_EXCEPTIONS)(
    "the SDK exports %s and an instance of it is classified with permanent %s",
    async (name, permanent) => {
      const sdk = (await import("@aws-sdk/client-sesv2")) as unknown as Record<
        string,
        new (options: { message: string; $metadata: object }) => Error
      >;
      const ExceptionClass = sdk[name];
      expect(ExceptionClass).toBeTypeOf("function");

      const thrown = new ExceptionClass({ message: "x", $metadata: {} });

      expect(thrown.name).toBe(name);
      expect(classifySesError(thrown).permanent).toBe(permanent);
    },
  );
});
