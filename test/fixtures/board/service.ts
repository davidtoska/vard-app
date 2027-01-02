// Written by vard-ui types from the service "board" 1.0.0, for the client "web". Do not edit.
export const service = { id: "board", version: "1.0.0" } as const;

export type Service = {
  clients: "web";
  views: {
    "user.list": { params: never; fields: "id" | "name" | "email" | "town"; sort: "name"; relations: {} };
    "site.list": { params: never; fields: "id" | "name" | "jobs.count"; sort: "name"; relations: {} };
    "site.get": { params: "site_id"; fields: "id" | "name"; sort: never; relations: { "jobs": "status" | "count" | "cost_sum" } };
    "job.list": { params: "site_id" | "status"; fields: "id" | "version" | "title" | "status" | "due_on" | "cost" | "tools" | "assignee.name" | "label.label" | "label.color"; sort: "title" | "due_on"; relations: {} };
    "job.due": { params: "assignee_id" | "due_by"; fields: "id" | "title" | "due_on"; sort: "title"; relations: {} };
    "job.summary": { params: never; fields: "status" | "jobs" | "cost_sum"; sort: "status"; relations: {} };
    "job.total": { params: never; fields: "jobs" | "cost_sum"; sort: never; relations: {} };
    "job.costly": { params: never; fields: "id" | "title" | "cost"; sort: "title"; relations: {} };
    "constructor": { params: "constructor"; fields: "id" | "name" | "constructor" | "part"; sort: "constructor" | "name"; relations: {} };
  };
  commands: {
    "site.create": { input: "name"; output: "site_id"; errors: never };
    "job.create": { input: "site_id" | "title" | "due_on" | "assignee_id" | "label_id" | "tools"; output: "job_id"; errors: never };
    "job.setStatus": { input: "job_id" | "status" | "expected_version"; output: never; errors: "SameStatus" };
    "job.delete": { input: "job_id"; output: never; errors: never };
    "toString": { input: "name" | "constructor" | "part"; output: "constructor"; errors: never };
  };
  enums: {
    "JobStatus": "open" | "waiting" | "done";
    "Part": "constructor" | "valueOf";
  };
  choice_sets: "label";
};
