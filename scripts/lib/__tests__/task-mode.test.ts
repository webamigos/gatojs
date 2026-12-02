import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  TaskModeError,
  parseTaskModeLine,
  resolveTaskMode,
} from "../task-mode";

function catchError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const project = (agentsProject: string | undefined) =>
  resolveTaskMode({ isGatoRepository: false, agentsProject });

const plainLine = fc
  .string({ maxLength: 40 })
  .filter(
    (line) =>
      !/task mode/i.test(line) && !line.includes("\n") && !line.includes("\r"),
  );

const validLine = fc
  .record({
    marker: fc.constantFrom("", "- ", "* "),
    indent: fc.constantFrom("", " ", "  ", "\t"),
    caseFlags: fc.array(fc.boolean(), { minLength: 9, maxLength: 9 }),
    gap: fc.constantFrom("", " ", "   "),
    value: fc.constantFrom("light", "strict"),
    valueUpper: fc.boolean(),
    trailing: fc.constantFrom("", " ", "  "),
  })
  .map((parts) => {
    const key = [..."task mode"]
      .map((char, index) =>
        parts.caseFlags[index] ? char.toUpperCase() : char,
      )
      .join("");
    const value = parts.valueUpper ? parts.value.toUpperCase() : parts.value;
    return {
      line: `${parts.indent}${parts.marker}${key}:${parts.gap}${value}${parts.trailing}`,
      mode: parts.value,
    };
  });

describe("resolveTaskMode", () => {
  it("is strict inside the gato repository without AGENTS.project.md", () => {
    expect(
      resolveTaskMode({ isGatoRepository: true, agentsProject: undefined }),
    ).toBe("strict");
  });

  it("ignores a light declaration inside the gato repository", () => {
    expect(
      resolveTaskMode({
        isGatoRepository: true,
        agentsProject: "Task mode: light",
      }),
    ).toBe("strict");
  });

  it("is light in a project without AGENTS.project.md", () => {
    expect(project(undefined)).toBe("light");
  });

  it("is light in a project with an empty AGENTS.project.md", () => {
    expect(project("")).toBe("light");
  });

  it("is light in a project whose rules name no task mode", () => {
    expect(project("# Rules\n\nUse pnpm.\n")).toBe("light");
  });

  it("reads a strict declaration", () => {
    expect(project("Task mode: strict")).toBe("strict");
  });

  it("reads a light declaration", () => {
    expect(project("Task mode: light")).toBe("light");
  });

  it("reads a declaration behind a dash list marker", () => {
    expect(project("- Task mode: strict")).toBe("strict");
  });

  it("reads a declaration behind an asterisk list marker", () => {
    expect(project("* Task mode: strict")).toBe("strict");
  });

  it("reads a declaration regardless of case, padding and spacing", () => {
    expect(project("  task MODE:   Strict  ")).toBe("strict");
  });

  it("reads a declaration on a CRLF line", () => {
    expect(project("Task mode: strict\r\n")).toBe("strict");
  });

  it("ignores a mention in the middle of a sentence", () => {
    expect(project("The task mode: strict is described in AGENTS.md")).toBe(
      "light",
    );
  });

  it("rejects an unknown mode with a literal message", () => {
    const error = catchError(() => project("Task mode: fast"));
    expect(error).toBeInstanceOf(TaskModeError);
    expect(error).toHaveProperty("name", "TaskModeError");
    expect(error).toHaveProperty(
      "message",
      'AGENTS.project.md: unknown task mode "fast"; use light or strict',
    );
  });

  it("rejects conflicting declarations naming both values in order", () => {
    const error = catchError(() =>
      project("Task mode: strict\nTask mode: light"),
    );
    expect(error).toBeInstanceOf(TaskModeError);
    expect(error).toHaveProperty("name", "TaskModeError");
    expect(error).toHaveProperty(
      "message",
      "AGENTS.project.md names more than one task mode (strict, light); keep one line",
    );
  });

  it("rejects conflicting declarations in the opposite order", () => {
    expect(
      catchError(() => project("Task mode: light\nTask mode: strict")),
    ).toHaveProperty(
      "message",
      "AGENTS.project.md names more than one task mode (light, strict); keep one line",
    );
  });

  it("accepts the same value declared twice", () => {
    expect(project("Task mode: strict\n- Task mode: STRICT")).toBe("strict");
    expect(project("Task mode: light\nTask mode: light")).toBe("light");
  });

  test.prop([fc.array(plainLine, { maxLength: 12 })])(
    "is light for any text without a task mode line",
    (lines) => {
      expect(project(lines.join("\n"))).toBe("light");
    },
  );

  test.prop([fc.array(plainLine, { maxLength: 12 }), validLine, fc.nat()])(
    "returns the value of a single valid line at any position",
    (lines, valid, rawPosition) => {
      const position = rawPosition % (lines.length + 1);
      const withLine = [
        ...lines.slice(0, position),
        valid.line,
        ...lines.slice(position),
      ];
      expect(project(withLine.join("\n"))).toBe(valid.mode);
    },
  );
});

describe("parseTaskModeLine", () => {
  it("returns undefined when no line declares a mode", () => {
    expect(parseTaskModeLine("# Rules\nUse pnpm.")).toBeUndefined();
  });

  it("returns the declared mode", () => {
    expect(parseTaskModeLine("intro\n* task mode: LIGHT\n")).toBe("light");
  });

  test.prop([
    fc.array(
      fc.oneof(
        plainLine,
        validLine.map((v) => v.line),
      ),
      { maxLength: 8 },
    ),
  ])("gives the same result for LF and CRLF line endings", (lines) => {
    const text = lines.join("\n");
    const outcome = (input: string) => {
      try {
        return parseTaskModeLine(input);
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(outcome(text)).toBe(outcome(text.replace(/\n/g, "\r\n")));
  });
});
