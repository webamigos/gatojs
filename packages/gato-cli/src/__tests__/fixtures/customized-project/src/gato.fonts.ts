import localFont from "next/font/local";

const partnerFont = localFont({
  src: "./app/fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-partner",
});

export const fontVariables = partnerFont.variable;
