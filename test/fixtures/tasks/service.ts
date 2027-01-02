// Written by vard-ui types from the service "tasks" 1.0.0, for the client "web". Do not edit.
export const service = { id: "tasks", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "project.list": { params: never; fields: "id" | "name" | "private"; sort: "name"; relations: {} };
    "task.list": { params: "project_id" | "status"; fields: "id" | "version" | "title" | "status" | "due_on" | "cost" | "assignee.name"; sort: "due_on" | "title"; relations: {} };
  };
  commands: {
    "task.create": { input: "project_id" | "title" | "due_on"; output: "task_id"; errors: never };
    "task.setStatus": { input: "task_id" | "status" | "expected_version"; output: never; errors: never };
    "task.setCost": { input: "task_id" | "cost"; output: never; errors: never };
  };
  enums: {
    "TaskStatus": "todo" | "in_progress" | "done";
  };
  choice_sets: never;
};
