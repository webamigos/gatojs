import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { defineExternalService } from "@/shared/lib/external-services";
import {
  fakeExternalService,
  type ServiceFake,
} from "@/shared/lib/external-services/testing";
import { CALLER, SECRET_B } from "./service-world";

type Signing = typeof import("@/shared/lib/signing/webhook-signature");
type SignInput = Parameters<Signing["signWebhook"]>[0];

const { signer } = vi.hoisted(() => ({
  signer: { change: (input: SignInput): SignInput => input },
}));

// WHY: only the client signs with signWebhook; the check of the fake, verifyWebhook, stays real.
vi.mock("@/shared/lib/signing/webhook-signature", async (importOriginal) => {
  const original = await importOriginal<Signing>();
  return {
    ...original,
    signWebhook: (input: SignInput) =>
      original.signWebhook(signer.change(input)),
  };
});

const reports = defineExternalService({ id: "reports", env: () => null });
const REPORT = z.object({ id: z.string() });

const createReport = () =>
  reports.call(CALLER, {
    method: "POST",
    path: "/v1/folders/{folderId}/reports",
    params: { folderId: "f-1" },
    query: { notify: true },
    body: { title: "one" },
    idempotencyKey: "create-report-1",
    response: REPORT,
  });

const withText =
  (change: (lines: string[]) => string[]) =>
  (input: SignInput): SignInput => ({
    ...input,
    body: change(input.body.split("\n")).join("\n"),
  });

const withLine = (index: number, line: string) =>
  withText((lines) => lines.with(index, line));

let fake: ServiceFake;

beforeEach(() => {
  signer.change = (input) => input;
  fake = fakeExternalService(reports);
  fake.on("POST", "/v1/folders/{folderId}/reports", {
    status: 201,
    json: { id: "r-1" },
  });
});

afterEach(() => fake.restore());

describe("the signature check of the fake", () => {
  it("accepts the request that the client signed", async () => {
    expect(await createReport()).toEqual({ id: "r-1" });
  });

  it.each<[string, (input: SignInput) => SignInput]>([
    ["another secret", (input) => ({ ...input, secrets: [SECRET_B] })],
    ["another id", (input) => ({ ...input, id: "another-id" })],
    ["another time", (input) => ({ ...input, timestamp: input.timestamp - 1 })],
    ["another version", withLine(0, "gato-service-v2")],
    ["another method", withLine(1, "PUT")],
    ["the path template", withLine(2, "/v1/folders/{folderId}/reports")],
    ["the path without the query", withLine(2, "/v1/folders/f-1/reports")],
    ["another context", withLine(3, "e30")],
    ["another idempotency key", withLine(4, "create-report-2")],
    ["another body hash", withLine(5, "0")],
    ["a line less", withText((lines) => lines.slice(0, 5))],
  ])("refuses a signature made with %s", async (_name, change) => {
    signer.change = change;

    await expect(createReport()).rejects.toMatchObject({
      message: "fake reports: the signature does not verify",
    });
    expect(() => fake.restore()).toThrow(
      /^fake reports: the signature does not verify$/,
    );
  });

  it("covers every attempt of a call", async () => {
    let attempts = 0;
    fake.on("GET", "/v1/reports", () => {
      attempts += 1;
      signer.change = (input) => ({ ...input, secrets: [SECRET_B] });
      return attempts === 1 ? { status: 503 } : { status: 200, json: [] };
    });

    await expect(
      reports.call(CALLER, {
        method: "GET",
        path: "/v1/reports",
        response: z.array(REPORT),
      }),
    ).rejects.toMatchObject({
      message: "fake reports: the signature does not verify",
    });
    expect(() => fake.restore()).toThrow(
      /^fake reports: the signature does not verify$/,
    );
  });
});
