/* eslint-disable no-console -- the terminal UI: the console is its output */
import * as clack from "@clack/prompts";
import { stopChildren } from "./process.js";
import { CancelledError, type Prompter } from "./questions.js";
import { InterruptedError, type Ui } from "./ui.js";

async function interruptible<T>(work: () => Promise<T>): Promise<T> {
  let interrupted = false;
  const onInterrupt = (): void => {
    interrupted = true;
    stopChildren();
  };
  // WHY: Ctrl+C reaches the step's child process too; waiting for it to exit keeps the temp dir cleanup running.
  process.on("SIGINT", onInterrupt);
  let result: T;
  try {
    result = await work();
  } catch (error) {
    throw interrupted ? new InterruptedError() : error;
  } finally {
    process.off("SIGINT", onInterrupt);
  }
  if (interrupted) {
    throw new InterruptedError();
  }
  return result;
}

function answered<T>(value: T | symbol): Exclude<T, symbol> {
  if (clack.isCancel(value)) {
    throw new CancelledError("Cancelled");
  }
  return value as Exclude<T, symbol>;
}

export const clackPrompter: Prompter = {
  async multiselect(input) {
    return answered(
      await clack.multiselect({
        message: input.message,
        options: input.options,
        initialValues: input.initialValues,
        required: false,
      }),
    );
  },
  async text(input) {
    return answered(
      await clack.text({
        message: input.message,
        defaultValue: input.defaultValue,
        placeholder: input.placeholder,
        validate: input.validate
          ? (value) => input.validate?.(value ?? "")
          : undefined,
      }),
    );
  },
  async password(input) {
    return answered(
      await clack.password({
        message: input.message,
        validate: input.validate
          ? (value) => input.validate?.(value ?? "")
          : undefined,
      }),
    );
  },
  async select(input) {
    return answered(
      await clack.select({
        message: input.message,
        options: input.options as clack.Option<
          (typeof input.options)[number]["value"]
        >[],
        initialValue: input.initialValue,
      }),
    );
  },
  async confirm(input) {
    return answered(
      await clack.confirm({
        message: input.message,
        initialValue: input.initialValue,
      }),
    );
  },
};

export const clackUi: Ui = {
  intro: (title) => clack.intro(title),
  step: (message) => clack.log.step(message),
  info: (message) => clack.log.info(message),
  warn: (message) => clack.log.warn(message),
  note: (title, lines) => {
    clack.log.step(title);
    // WHY: a boxed clack note wraps long lines, which breaks copying a command with a long path.
    process.stdout.write(`${lines.map((line) => `   ${line}`).join("\n")}\n`);
  },
  outro: (message) => clack.outro(message),
  async task(label, work) {
    const spinner = clack.spinner({ cancelMessage: `${label}: stopped` });
    spinner.start(label);
    try {
      const result = await interruptible(work);
      spinner.stop(label);
      return result;
    } catch (error) {
      if (!(error instanceof InterruptedError)) {
        spinner.error(label);
      }
      throw error;
    }
  },
};

export const plainUi: Ui = {
  intro: (title) => console.log(title),
  step: (message) => console.log(message),
  info: (message) => console.log(message),
  warn: (message) => console.error(`Warning: ${message}`),
  note: (title, lines) =>
    console.log([`${title}:`, ...lines.map((line) => `  ${line}`)].join("\n")),
  outro: (message) => console.log(message),
  async task(label, work) {
    console.log(`${label}…`);
    return interruptible(work);
  },
};
