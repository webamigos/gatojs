export interface OrganizationMemberRow {
  memberId: string;
  userId: string;
  name: string;
  email: string;
  role: string;
  suspended: boolean;
  assignableRoles: string[];
}

export interface OrganizationMemberListItem extends OrganizationMemberRow {
  joinedAt: string;
}

export interface OrganizationInvitationRow {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string | null;
  expired: boolean;
}
