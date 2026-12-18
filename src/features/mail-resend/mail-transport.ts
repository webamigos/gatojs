import { defineMailTransport } from "@/shared/lib/mail";
import { readMailResendEnv } from "./env";
import { createResendTransport } from "./services/resend-transport";

type Client = Parameters<typeof createResendTransport>[0] extends {
  client: () => Promise<infer C>;
}
  ? C
  : never;

let clientPromise: Promise<Client> | undefined;

async function createClient(): Promise<Client> {
  const { Resend } = await import("resend");
  return new Resend(readMailResendEnv().apiKey) as unknown as Client;
}

function getClient(): Promise<Client> {
  clientPromise ??= createClient().catch((error: unknown) => {
    clientPromise = undefined;
    throw error;
  });
  return clientPromise;
}

export const mailTransport = defineMailTransport({
  ...createResendTransport({ client: getClient }),
  detectFrom: "RESEND_API_KEY",
});
