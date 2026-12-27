const HIDDEN_BELOW_LG = "max-lg:hidden";
const HIDDEN_BELOW_XL = "max-xl:hidden";

export const LG_COLUMN = {
  className: HIDDEN_BELOW_LG,
  cellClassName: HIDDEN_BELOW_LG,
};

export const XL_COLUMN = {
  className: HIDDEN_BELOW_XL,
  cellClassName: HIDDEN_BELOW_XL,
};

// WHY: the row colours of hover are translucent, so the sticky cell repeats them mixed
// with the card; otherwise the cells below would shine through.
const STICKY_CELL =
  "sticky right-0 z-10 bg-card transition-colors [tr:hover>&]:bg-[color-mix(in_srgb,var(--muted)_50%,var(--card))] [tr[data-state=selected]>&]:bg-muted";

export const STICKY_ACTIONS_COLUMN = {
  className: "sticky right-0 z-10 bg-muted",
  cellClassName: STICKY_CELL,
};

export function stickyActionsColumn(label: string) {
  return {
    id: "actions",
    enableSorting: false,
    enableHiding: false,
    header: () => <span className="sr-only">{label}</span>,
    meta: STICKY_ACTIONS_COLUMN,
  };
}
