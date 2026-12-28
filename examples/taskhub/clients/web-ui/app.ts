import { createWebClient, type WebClient } from "../../gen/clients/web.js";
import type { ProjectTasksItem, TaskStatus } from "../../gen/types.js";

export interface WebUiState {
  projectId: string;
  cachedProjectTasks: ProjectTasksItem[] | null;
  cachedMyTasks: Array<{ id: string; title: string; status: TaskStatus }> | null;
  invalidatedHistory: string[][];
}

/**
 * Client 1: Web UI controller built on the generated `web` SDK.
 * Notice: `adminTaskAudit` does not exist on `WebClient` at all (compile-time guarantee).
 */
export function createTaskHubWebController(opts: {
  baseUrl: string;
  sessionToken: string;
  projectId: string;
  fetch?: typeof globalThis.fetch;
}) {
  const state: WebUiState = {
    projectId: opts.projectId,
    cachedProjectTasks: null,
    cachedMyTasks: null,
    invalidatedHistory: [],
  };

  const client: WebClient = createWebClient({
    baseUrl: opts.baseUrl,
    fetch: opts.fetch,
    getHeaders: () => ({ "x-session-token": opts.sessionToken }),
    onInvalidate: (viewNames) => {
      state.invalidatedHistory.push(viewNames);
      if (viewNames.includes("projectTasks")) {
        state.cachedProjectTasks = null;
      }
      if (viewNames.includes("myAssignedTasks")) {
        state.cachedMyTasks = null;
      }
    },
  });

  return {
    state,
    client,
    async loadProjectTasks() {
      if (state.cachedProjectTasks !== null) return state.cachedProjectTasks;
      const res = await client.views.projectTasks({ params: { project_id: state.projectId } });
      state.cachedProjectTasks = res.items;
      return res.items;
    },
    async loadMyTasks() {
      if (state.cachedMyTasks !== null) return state.cachedMyTasks;
      const res = await client.views.myAssignedTasks({});
      state.cachedMyTasks = res.items;
      return res.items;
    },
    async createTask(
      title: string,
      opts?: { assignee_id?: string; category_id?: string; internal_cost_cents?: number },
    ) {
      const res = await client.commands.createTask({
        project_id: state.projectId,
        title,
        ...opts,
      });
      return res.data;
    },
    async archiveTask(taskId: string, expectedVersion: number, idempotencyKey?: string) {
      const res = await client.commands.archiveTask(
        { task_id: taskId, expected_version: expectedVersion },
        { idempotencyKey },
      );
      return res.data;
    },
  };
}
