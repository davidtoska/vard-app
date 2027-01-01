// Written by vard-ui types from the service "taskhub" 1.0.0, for the client "web". Do not edit.
export const service = { id: "taskhub", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "project.list": { params: never; fields: "id" | "slug" | "name" | "is_private"; sort: "name" | "created_at"; relations: {} };
    "task.byProject": { params: "project_id" | "status"; fields: "id" | "project_id" | "title" | "status" | "assignee_id" | "category_id" | "internal_cost_cents" | "version" | "created_at" | "assignee.id" | "assignee.name" | "assignee.email" | "category.key" | "category.label" | "category.color" | "category.active"; sort: "created_at" | "status"; relations: {} };
    "task.mine": { params: never; fields: "id" | "title" | "status" | "internal_cost_cents" | "version" | "category.label" | "category.color"; sort: never; relations: {} };
  };
  commands: {
    "project.create": { input: "slug" | "name" | "is_private"; output: "project_id" };
    "task.create": { input: "project_id" | "title" | "assignee_id" | "category_id" | "internal_cost_cents"; output: "task_id" | "version" };
    "task.archive": { input: "task_id" | "expected_version"; output: "task_id" | "status" | "version" };
  };
  enums: {
    "TaskStatus": "todo" | "in_progress" | "done" | "archived";
  };
};
