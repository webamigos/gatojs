const PUPIL =
  "M16 4.5c3.2 3 4.6 7 4.6 11.5S19.2 24.5 16 27.5c-3.2-3-4.6-7-4.6-11.5S12.8 7.5 16 4.5Z";
const RING = "M16 1a15 15 0 1 0 0 30 15 15 0 1 0 0-30Z";

export type GatoEyeProps = {
  variant: "brand" | "mono";
  className?: string;
  narrow?: boolean;
};

export function GatoEye({ variant, className, narrow }: GatoEyeProps) {
  if (variant === "mono") {
    return (
      <svg
        viewBox="0 0 32 32"
        aria-hidden="true"
        focusable="false"
        className={className}
      >
        <path fillRule="evenodd" fill="currentColor" d={`${RING}${PUPIL}`} />
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <circle cx="16" cy="16" r="15" fill="#F4B740" />
      <path
        d={PUPIL}
        fill="#13111C"
        style={{
          transformOrigin: "16px 16px",
          transform: narrow ? "scaleX(0.45)" : undefined,
          transition: "transform 150ms ease-out",
        }}
      />
    </svg>
  );
}
