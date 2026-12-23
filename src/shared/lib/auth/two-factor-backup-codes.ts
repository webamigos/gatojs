import { symmetricDecrypt, type SecretConfig } from "better-auth/crypto";
import { z } from "zod";

const storedCodesSchema = z.array(z.string());

function parsedOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    // WHY: the message of a JSON error quotes the text, which holds the codes.
    return null;
  }
}

export async function countBackupCodes(
  encrypted: string,
  key: string | SecretConfig,
): Promise<number> {
  const text = await symmetricDecrypt({ key, data: encrypted });
  const codes = storedCodesSchema.safeParse(parsedOrNull(text));
  if (!codes.success) {
    throw new Error("Stored backup codes are not a list of codes");
  }
  return codes.data.length;
}
