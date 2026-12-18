import type { SESv2Client } from "@aws-sdk/client-sesv2";
import { defineMailTransport } from "@/shared/lib/mail";
import { readMailSesEnv } from "./env";
import { createSesTransport } from "./services/ses-transport";

let sharedClient: Promise<SESv2Client> | undefined;

function createClient(): Promise<SESv2Client> {
  return import("@aws-sdk/client-sesv2").then(
    ({ SESv2Client: Client }) =>
      new Client({ region: readMailSesEnv().region }),
  );
}

function sesClient(): Promise<SESv2Client> {
  sharedClient ??= createClient().catch((error: unknown) => {
    sharedClient = undefined;
    throw error;
  });
  return sharedClient;
}

export const mailTransport = defineMailTransport(
  createSesTransport({
    client: sesClient,
    settings: () => readMailSesEnv(),
  }),
);
