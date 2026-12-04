import type { IncomingMessage, ServerResponse } from "node:http";
import type { WorkerDashboardOptions } from "./options";

export const DASHBOARD_BASE_PATH = "/admin/queues";

export type DashboardHandler = (
  request: IncomingMessage,
  response: ServerResponse,
) => void;

export async function createDashboardHandler(
  options: WorkerDashboardOptions,
): Promise<DashboardHandler> {
  const [
    { default: express },
    { createBullBoard },
    { BullMQAdapter },
    { ExpressAdapter },
  ] = await Promise.all([
    import("express"),
    import("@bull-board/api"),
    import("@bull-board/api/bullMQAdapter"),
    import("@bull-board/express"),
  ]);
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(DASHBOARD_BASE_PATH);
  createBullBoard({
    queues: options
      .queues()
      .map(
        (queue) => new BullMQAdapter(queue, { readOnlyMode: options.readOnly }),
      ),
    serverAdapter,
  });
  const app = express();
  app.use(DASHBOARD_BASE_PATH, serverAdapter.getRouter());
  return app;
}
