import "server-only";

import {
  decryptForOrganization,
  encryptForOrganization,
} from "@/features/encryption/services/organization-encryption";

export interface SealedEndpointSecrets {
  organizationId: string;
  secretCiphertext: string;
  previousSecretCiphertext: string | null;
  previousSecretExpiresAt: Date | null;
}

export async function sealSecret(
  organizationId: string,
  secret: string,
): Promise<string> {
  return encryptForOrganization(organizationId, secret);
}

function validCiphertexts(
  {
    secretCiphertext,
    previousSecretCiphertext,
    previousSecretExpiresAt,
  }: SealedEndpointSecrets,
  now: Date,
): string[] {
  const previousValidUntil = previousSecretExpiresAt?.getTime() ?? 0;
  if (
    previousSecretCiphertext === null ||
    previousValidUntil <= now.getTime()
  ) {
    return [secretCiphertext];
  }
  return [secretCiphertext, previousSecretCiphertext];
}

export async function openSecrets(
  endpoint: SealedEndpointSecrets,
  now: Date,
): Promise<string[]> {
  return Promise.all(
    validCiphertexts(endpoint, now).map((ciphertext) =>
      decryptForOrganization(endpoint.organizationId, ciphertext),
    ),
  );
}
