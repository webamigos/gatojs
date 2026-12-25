export interface Grant {
  userId: string;
  clientId: string;
  organizationId: string;
}

export type GrantScope = Partial<Grant>;
