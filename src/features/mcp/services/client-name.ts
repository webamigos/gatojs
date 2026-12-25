import { prisma } from "@/shared/lib/prisma";
import { displayClientName } from "./client-display-name";

export async function clientNameOf(clientId: string): Promise<string | null> {
  const client = await prisma.oauthClient.findUnique({
    where: { clientId },
    select: { name: true },
  });
  return displayClientName(client?.name);
}
