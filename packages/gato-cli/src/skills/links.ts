import {
  lstat,
  mkdir,
  readdir,
  readlink,
  rmdir,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import type { Stats } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { compareCodePoint } from "../compare.js";

export const AGENT_SKILLS_DIR = ".agents/skills";
export const CLAUDE_SKILLS_DIR = ".claude/skills";

export type SkillLinkReport = {
  linked: string[];
  replaced: string[];
  removed: string[];
  skipped: string[];
};

type LinkInput = { projectDir: string; platform: NodeJS.Platform };

function emptyReport(): SkillLinkReport {
  return { linked: [], replaced: [], removed: [], skipped: [] };
}

async function orMissing<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export async function agentSkillNames(
  agentsDir: string,
): Promise<string[] | null> {
  const entries = await orMissing(readdir(agentsDir, { withFileTypes: true }));
  if (entries === null) {
    return null;
  }
  const names: string[] = [];
  for (const entry of entries.filter((dirent) => dirent.isDirectory())) {
    const skillFile = await orMissing(
      stat(join(agentsDir, entry.name, "SKILL.md")),
    );
    if (skillFile?.isFile()) {
      names.push(entry.name);
    }
  }
  return names;
}

async function linkTarget(link: string): Promise<string> {
  return resolve(dirname(link), await readlink(link));
}

async function createLink(
  link: string,
  skillDir: string,
  platform: NodeJS.Platform,
): Promise<void> {
  await mkdir(dirname(link), { recursive: true });
  if (platform === "win32") {
    await symlink(skillDir, link, "junction");
    return;
  }
  await symlink(relative(dirname(link), skillDir), link, "dir");
}

async function isEmptyDirectory(path: string): Promise<boolean> {
  return (await readdir(path)).length === 0;
}

async function prepareLinkSlot(
  link: string,
  existing: Stats,
  skillDir: string,
): Promise<"free" | "correct" | "occupied"> {
  if (existing.isSymbolicLink()) {
    if ((await linkTarget(link)) === skillDir) {
      return "correct";
    }
    await unlink(link);
    return "free";
  }
  if (existing.isDirectory() && (await isEmptyDirectory(link))) {
    await rmdir(link);
    return "free";
  }
  return "occupied";
}

async function removeStaleLinks(
  claudeDir: string,
  agentsDir: string,
  skills: ReadonlySet<string>,
): Promise<string[]> {
  const names = (await orMissing(readdir(claudeDir))) ?? [];
  const removed: string[] = [];
  for (const name of names) {
    const link = join(claudeDir, name);
    if (skills.has(name) || !(await lstat(link)).isSymbolicLink()) {
      continue;
    }
    const target = await linkTarget(link);
    const targetSkill = relative(agentsDir, target).split(sep)[0];
    if (target.startsWith(agentsDir + sep) && !skills.has(targetSkill)) {
      await unlink(link);
      removed.push(name);
    }
  }
  return removed;
}

export async function linkAgentSkills(
  input: LinkInput,
): Promise<SkillLinkReport> {
  const agentsDir = resolve(input.projectDir, AGENT_SKILLS_DIR);
  const claudeDir = resolve(input.projectDir, CLAUDE_SKILLS_DIR);
  const names = await agentSkillNames(agentsDir);
  if (names === null) {
    return emptyReport();
  }
  const report = emptyReport();
  const toReportPath = (name: string) => `${CLAUDE_SKILLS_DIR}/${name}`;
  for (const name of names) {
    const link = join(claudeDir, name);
    const skillDir = join(agentsDir, name);
    const existing = await orMissing(lstat(link));
    const slot =
      existing === null
        ? "free"
        : await prepareLinkSlot(link, existing, skillDir);
    if (slot === "occupied") {
      report.skipped.push(toReportPath(name));
    } else if (slot === "free") {
      await createLink(link, skillDir, input.platform);
      (existing === null ? report.linked : report.replaced).push(
        toReportPath(name),
      );
    }
  }
  const removed = await removeStaleLinks(claudeDir, agentsDir, new Set(names));
  report.removed.push(...removed.map(toReportPath));
  for (const list of Object.values(report)) {
    list.sort(compareCodePoint);
  }
  return report;
}

export function skillLinkMessages(report: SkillLinkReport): {
  info: string[];
  warnings: string[];
} {
  return {
    info: [
      ...report.linked.map((path) => `linked ${path}`),
      ...report.replaced.map((path) => `relinked ${path}`),
      ...report.removed.map((path) => `removed stale link ${path}`),
    ],
    warnings: report.skipped.map((path) => {
      const skill = `${AGENT_SKILLS_DIR}/${path.slice(CLAUDE_SKILLS_DIR.length + 1)}`;
      return `${path} is not a link to ${skill}; left as is (move it to ${skill} to share it with every agent)`;
    }),
  };
}
