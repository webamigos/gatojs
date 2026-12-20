import type { Option, Prompter } from "../questions.js";

export type PromptMethod =
  "multiselect" | "text" | "password" | "select" | "confirm";

export type PromptInput = {
  message: string;
  options?: Option<string>[];
  initialValues?: string[];
  initialValue?: unknown;
  defaultValue?: string;
  placeholder?: string;
  validate?: (value: string) => string | undefined;
};

export type PromptCall = { method: PromptMethod; input: PromptInput };

export type ScriptedAnswer = {
  method: PromptMethod;
  answer: unknown;
};

export function scriptedPrompter(script: ScriptedAnswer[]): {
  prompter: Prompter;
  calls: PromptCall[];
} {
  const calls: PromptCall[] = [];
  const queue = [...script];
  async function next(
    method: PromptMethod,
    input: PromptInput,
  ): Promise<unknown> {
    calls.push({ method, input });
    const entry = queue.shift();
    if (entry === undefined) {
      throw new Error(`unexpected prompt: ${method} "${input.message}"`);
    }
    if (entry.method !== method) {
      throw new Error(
        `expected a ${entry.method} prompt, got ${method} "${input.message}"`,
      );
    }
    if (entry.answer instanceof Error) {
      throw entry.answer;
    }
    if (typeof entry.answer === "function") {
      return (entry.answer as (input: PromptInput) => unknown)(input);
    }
    return entry.answer;
  }
  const prompter: Prompter = {
    multiselect: async (input) =>
      (await next("multiselect", input)) as string[],
    text: async (input) => (await next("text", input)) as string,
    password: async (input) => (await next("password", input)) as string,
    select: async <T extends string>(input: {
      message: string;
      options: Option<T>[];
      initialValue: T;
    }) => (await next("select", input)) as T,
    confirm: async (input) => (await next("confirm", input)) as boolean,
  };
  return { prompter, calls };
}

export const silentPrompter: Prompter = scriptedPrompter([]).prompter;

export type PromptRule = {
  method: PromptMethod;
  message: string | RegExp;
  answer: unknown;
};

function matchesMessage(pattern: string | RegExp, message: string): boolean {
  return typeof pattern === "string"
    ? pattern === message
    : pattern.test(message);
}

export function rulePrompter(rules: PromptRule[]): {
  prompter: Prompter;
  calls: PromptCall[];
} {
  const calls: PromptCall[] = [];
  async function next(
    method: PromptMethod,
    input: PromptInput,
  ): Promise<unknown> {
    calls.push({ method, input });
    const rule = rules.find(
      (candidate) =>
        candidate.method === method &&
        matchesMessage(candidate.message, input.message),
    );
    if (rule === undefined) {
      throw new Error(`unexpected prompt: ${method} "${input.message}"`);
    }
    if (rule.answer instanceof Error) {
      throw rule.answer;
    }
    if (typeof rule.answer === "function") {
      return (rule.answer as (input: PromptInput) => unknown)(input);
    }
    return rule.answer;
  }
  const prompter: Prompter = {
    multiselect: async (input) =>
      (await next("multiselect", input)) as string[],
    text: async (input) => (await next("text", input)) as string,
    password: async (input) => (await next("password", input)) as string,
    select: async <T extends string>(input: {
      message: string;
      options: Option<T>[];
      initialValue: T;
    }) => (await next("select", input)) as T,
    confirm: async (input) => (await next("confirm", input)) as boolean,
  };
  return { prompter, calls };
}
