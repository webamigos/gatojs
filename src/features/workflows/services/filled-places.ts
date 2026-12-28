type Permissions = readonly string[];

function takePlace(
  needs: Permissions,
  held: Permissions,
  heldAt: Map<number, Permissions>,
  tried: Set<number>,
): boolean {
  return needs.some((permission, place) => {
    if (tried.has(place) || !held.includes(permission)) {
      return false;
    }
    tried.add(place);
    const current = heldAt.get(place);
    const isFree =
      current === undefined || takePlace(needs, current, heldAt, tried);
    if (isFree) {
      heldAt.set(place, held);
    }
    return isFree;
  });
}

// WHY: a person who holds several permissions moves to another place when somebody else
// can take only this one, so the order of the approvals never blocks a record.
export function filledPlaces(
  needs: Permissions,
  approvals: readonly Permissions[],
): number {
  const heldAt = new Map<number, Permissions>();
  return approvals.filter((held) => takePlace(needs, held, heldAt, new Set()))
    .length;
}
