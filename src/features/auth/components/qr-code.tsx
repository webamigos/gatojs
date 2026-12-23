import type { ReactNode } from "react";
import { encode } from "uqr";

const QUIET_ZONE_MODULES = 4;

function darkRunsPath(modules: readonly (readonly boolean[])[]): string {
  return modules
    .flatMap((row, y) =>
      row.flatMap((dark, x) => {
        if (!dark || row[x - 1]) {
          return [];
        }
        const end = row.indexOf(false, x);
        const length = (end === -1 ? row.length : end) - x;
        return [`M${x} ${y}h${length}v1h-${length}z`];
      }),
    )
    .join("");
}

export function QrCode({
  value,
  label,
}: {
  value: string;
  label: string;
}): ReactNode {
  const { data, size } = encode(value, {
    ecc: "M",
    border: QUIET_ZONE_MODULES,
  });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="size-56 max-w-full rounded-md"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={darkRunsPath(data)} fill="#000" />
    </svg>
  );
}
