import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { lockForOrganization } from "@/shared/lib/tenant-scope";

type Organization = Pick<PersonContext, "organizationId">;

// WHY: every command that saves the id of a person takes this lock, and so does the removal of
// personal data. So a row is either saved before the removal, which takes it away, or refused.
export function lockPerson(
  tx: DataScopeClient,
  { organizationId }: Organization,
  personId: string,
): Promise<void> {
  return lockForOrganization(tx, organizationId, `contacts.person.${personId}`);
}

// WHY: always taken before the lock of a person, so two commands never wait for each other.
export function lockPeopleOfCompany(
  tx: DataScopeClient,
  { organizationId }: Organization,
  companyId: string,
): Promise<void> {
  return lockForOrganization(
    tx,
    organizationId,
    `contacts.company-people.${companyId}`,
  );
}
