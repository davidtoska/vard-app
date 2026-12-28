import { type AdminClient, createAdminClient } from "../../gen/clients/admin.js";

/**
 * Client 2: Admin CLI controller built on the generated `admin` SDK.
 * Unlike `web`, `admin` has access to `adminTaskAudit` and choice-set management.
 */
export function createTaskHubAdminCli(opts: {
  baseUrl: string;
  sessionToken: string;
  fetch?: typeof globalThis.fetch;
}) {
  const invalidated: string[][] = [];

  const client: AdminClient = createAdminClient({
    baseUrl: opts.baseUrl,
    fetch: opts.fetch,
    getHeaders: () => ({ "x-session-token": opts.sessionToken }),
    onInvalidate: (viewNames) => {
      invalidated.push(viewNames);
    },
  });

  return {
    client,
    invalidated,
    audit: () => client.views.adminTaskAudit({}),
    listProjectTasks: (projectId: string) =>
      client.views.projectTasks({ params: { project_id: projectId } }),
    createTask: (projectId: string, title: string, categoryId?: string) =>
      client.commands.createTask({
        project_id: projectId,
        title,
        ...(categoryId ? { category_id: categoryId } : {}),
      }),
    archiveTask: (taskId: string, expectedVersion: number, idempotencyKey?: string) =>
      client.commands.archiveTask(
        { task_id: taskId, expected_version: expectedVersion },
        { idempotencyKey },
      ),
    createCategory: (key: string, label: string, color = "#64748b") =>
      client.options.create({ set_key: "task_category", key, label, color }),
    archiveCategory: (id: string) => client.options.archive({ id }),
    listCategories: (includeArchived = false) =>
      client.options.list("task_category", includeArchived),
  };
}
