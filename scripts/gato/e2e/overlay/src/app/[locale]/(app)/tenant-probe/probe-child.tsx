import { countMembers } from "./count-members";

interface ProbeChildProps {
  organizationId: string;
  renderId: string;
}

export async function ProbeChild({
  organizationId,
  renderId,
}: ProbeChildProps) {
  const members = await countMembers(organizationId);
  return (
    <span data-testid="probe-child" data-render={renderId}>
      {members}
    </span>
  );
}
