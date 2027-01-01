export interface FlagsDoctorInput {
  today: string;
  files: readonly { path: string; source: string }[];
}

const COMMENT_OR_STRING =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g;
const REMOVE_BY = /\bremoveBy\s*:/;
const REMOVE_BY_DAY = /\bremoveBy\s*:\s*(["'`])(\d{4}-\d{2}-\d{2})\1/;
const KEY = /\bkey\s*:\s*(["'`])(.+?)\1/;

function withoutComments(source: string): string {
  return source.replace(COMMENT_OR_STRING, (text) =>
    text.startsWith("/") ? " " : text,
  );
}

function linesOfFile(
  { path, source }: FlagsDoctorInput["files"][number],
  today: string,
): string[] {
  const flags = withoutComments(source)
    .split(/\bdefineFlag\b/)
    .filter((flag) => REMOVE_BY.test(flag));
  const late = flags.flatMap((flag) => {
    const day = REMOVE_BY_DAY.exec(flag)?.[2];
    return day !== undefined && day < today
      ? [
          `flags: ${KEY.exec(flag)?.[2]} in ${path} was due for removal on ${day}. Remove the flag and its old code, or give it a later removeBy.`,
        ]
      : [];
  });
  return flags.every((flag) => REMOVE_BY_DAY.test(flag))
    ? late
    : [
        ...late,
        `flags: ${path} has a removeBy that is not written as a day, so it was not checked.`,
      ];
}

export function flagsDoctorLines({ today, files }: FlagsDoctorInput): string[] {
  return files.flatMap((file) => linesOfFile(file, today));
}
