export type GuardState = {
  suspended: boolean;
  banExpires: string | null;
  sessionGate: { authoritative: boolean; path: string };
  activeAdmins: number;
  isLastActiveAdmin: boolean;
};
