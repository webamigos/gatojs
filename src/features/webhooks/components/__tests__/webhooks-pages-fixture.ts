import { createTranslator } from "next-intl";
import { prisma } from "@/shared/lib/prisma";
import coreMessages from "@/app/messages/en.json";
import usersMessages from "@/features/users/i18n/en.json";
import webhooksMessages from "../../i18n/en.json";
import { routing } from "./webhooks-ui-fixture";

const messages = {
  ...coreMessages,
  users: usersMessages,
  webhooks: webhooksMessages,
};

export const intlServer = {
  setRequestLocale: () => undefined,
  getLocale: async () => "en",
  getTranslations: async (scope?: string | { namespace?: string }) =>
    createTranslator({
      locale: "en",
      messages,
      namespace: (typeof scope === "string"
        ? scope
        : scope?.namespace) as never,
      onError: (error) => {
        throw error;
      },
    }),
};

export const navigation = {
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
};

export const pageRouting = {
  ...routing,
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
};

export async function seedPageEndpoint(
  organizationId: string,
  id: string,
  description: string,
): Promise<void> {
  await prisma.webhookEndpoint.create({
    data: {
      id,
      organizationId,
      url: "https://hooks.example.com/in",
      description,
      events: ["organizations.member-added"],
      secretCiphertext: "sealed",
      createdAt: new Date("2026-12-18T10:00:00.000Z"),
    },
  });
}
