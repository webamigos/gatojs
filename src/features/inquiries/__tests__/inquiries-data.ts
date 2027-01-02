export const ORG_A = "0190a000-0000-7000-8000-00000000000a";
export const ORG_B = "0190a000-0000-7000-8000-00000000000b";
export const ORG_A_IN_ADDRESS = "AZCgAAAAcACAAAAAAAAACg";
export const ORG_B_IN_ADDRESS = "AZCgAAAAcACAAAAAAAAACw";

export const KEY = "k7Rz-Qw_AAAAAAAAAAAAAA";
export const OTHER_KEY = "k7Rz-Qw_AAAAAAAAAAAAAQ";
export const UNKNOWN_KEY = "k7Rz-Qw_AAAAAAAAAAAAAg";

export const ADDRESS = "AZCgAAAAcACAAAAAAAAACgk7Rz-Qw_AAAAAAAAAAAAAA";

export const MALFORMED_ADDRESSES: [string, unknown][] = [
  ["an empty text", ""],
  ["43 characters", ADDRESS.slice(0, 43)],
  ["45 characters", `${ADDRESS}A`],
  ["a space at the end", `${ADDRESS} `],
  ["a line break at the end", `${ADDRESS}\n`],
  ["a line break in place of a character", `${ADDRESS.slice(0, 43)}\n`],
  ["a plus", `${ADDRESS.slice(0, 43)}+`],
  ["a slash", `${ADDRESS.slice(0, 43)}/`],
  ["an equals sign", `${ADDRESS.slice(0, 43)}=`],
  ["a letter outside ASCII", `${ADDRESS.slice(0, 43)}ą`],
  ["a plus in the organization", `+${ADDRESS.slice(1)}`],
  ["another spelling of the same organization", `AZCgAAAAcACAAAAAAAAACh${KEY}`],
  ["undefined", undefined],
  ["null", null],
  ["a number", 44],
  ["an array with a good address", [ADDRESS]],
  ["an object that turns into a good address", { toString: () => ADDRESS }],
];

export const CONSENT = "I agree to an answer by email";

export const FORM_FIELDS = {
  title: "Ask us",
  introduction: "We answer in a day",
  consentText: CONSENT,
  locale: "en",
  nameField: "optional",
  phoneField: "optional",
  companyField: "optional",
} as const;

export const FORM_MAILS = {
  isConfirmationOn: true,
  notifiedUserIds: [] as string[],
};

export const FORM_INPUT = { ...FORM_FIELDS, ...FORM_MAILS };
