import { McpServer } from "skybridge/server";
import { z } from "zod";
import { createWorkPlan, type PlannerTask } from "./planner.js";

const server = new McpServer(
  {
    name: "cognitive-daily-planner",
    version: "0.0.1",
  },
  { capabilities: {} },
)
  .registerTool(
    {
      name: "plan-work-day",
      description:
        "Convert unstructured work notes, tasks, and messages into an editable cognitive daily planner.",
      inputSchema: {
        workInput: z
          .string()
          .optional()
          .describe("Unstructured work input such as notes, tasks, messages, or ideas."),
      },
      annotations: {
        title: "Plan workday",
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
      _meta: {
        "openai/toolInvocation/invoking": "Planning workday...",
        "openai/toolInvocation/invoked": "Workday planned.",
      },
      view: {
        component: "plan-work-day",
        description: "Cognitive Daily Planner",
      },
    },
    async ({ workInput }) => {
      const plan = createWorkPlan(workInput ?? "");

      return {
        structuredContent: plan,
        content: [{ type: "text", text: formatTasks(plan.tasks) }],
        isError: false,
      };
    },
  );

function formatTasks(tasks: PlannerTask[]): string {
  if (tasks.length === 0) {
    return "No tasks found.";
  }

  return tasks
    .map(
      (task) =>
        `${task.deferred ? "TOMORROW" : "TODAY"} | ${task.scheduledTime} | ${task.title} | ${task.priority} | ${task.workType} | ${task.estimatedDuration} min`,
    )
    .join("\n");
}

if (process.env.NODE_ENV === "production") {
  const { default: manifest } = await import("./vite-manifest.js");
  server.setViteManifest(manifest);
}

export default await server.run();

export type AppType = typeof server;
