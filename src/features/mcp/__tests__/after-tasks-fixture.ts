type AfterTask = () => unknown;

const waitingTasks: AfterTask[] = [];

export function after(task: AfterTask): void {
  waitingTasks.push(task);
}

export function forgetAfterTasks(): void {
  waitingTasks.length = 0;
}

async function runWaitingTasks(): Promise<void> {
  await Promise.all(waitingTasks.splice(0).map((task) => task()));
}

// WHY: Next.js runs the tasks when the socket closes, also before the answer is ready, and a task
// given to after() later than that never runs.
export function callerWhoLeaves() {
  const connection = new AbortController();
  const tasks = Promise.withResolvers<void>();
  const progress = { tasksEnded: false };
  connection.signal.addEventListener("abort", () => {
    runWaitingTasks().then(() => {
      progress.tasksEnded = true;
      tasks.resolve();
    }, tasks.reject);
  });
  return {
    signal: connection.signal,
    leave: () => connection.abort(),
    tasksDone: tasks.promise,
    progress,
  };
}
