# Introduction

This page builds a small interface, one step at a time. It ends with a whole document. The standard itself is in [`spec/`](../spec/1-format.md).

The service is the one in [`conformance/validation/service.json`](../conformance/validation/service.json): projects with tasks. It has the view `project.list`, the view `task.list` with the param `project_id`, and the command `task.create`.

## 1. What it is for

An interface is written for one service and one of its clients. The texts are in the languages it lists.

```json
"service": { "id": "tasks", "version": "1.0.0" },
"client": "web",
"languages": ["en", "nb"]
```

## 2. A screen with a list

A screen has a title and components. A list shows the rows of a view, and names the fields to show.

```json
"projects": {
  "title": { "en": "Projects", "nb": "Prosjekter" },
  "root": "list",
  "components": {
    "list": {
      "type": "list",
      "view": "project.list",
      "columns": [{ "field": "name" }],
      "open": { "screen": "project", "params": { "project_id": { "field": "id" } } }
    }
  }
}
```

`open` says where a row leads: to the screen `project`, which gets the `id` of the row as its param. The list has no rule about who sees which projects. The service answers with the rows the caller may see.

## 3. A screen with a param, a list and a form

The second screen is opened with a `project_id`. It gives that value to the view, and to the command.

```json
"project": {
  "title": "Tasks",
  "params": { "project_id": { "type": "uuid" } },
  "root": "page",
  "components": {
    "page": { "type": "group", "children": ["tasks", "new_task"] },
    "tasks": {
      "type": "list",
      "view": "task.list",
      "params": { "project_id": { "param": "project_id" } },
      "filters": ["status", { "param": "assignee_id", "label": "Assignee", "options": { "view": "user.list", "value": "id", "label": "name" } }],
      "columns": [{ "field": "title" }, { "field": "status" }, { "field": "assignee.name", "label": "Assignee" }]
    },
    "new_task": {
      "type": "form",
      "command": "task.create",
      "fields": [{ "input": "title" }, { "input": "due_on", "label": "Due" }],
      "values": { "project_id": { "param": "project_id" } }
    }
  }
}
```

The components are a flat list, and the group names its children by id. A filter is a param of the view that the user may set: `status` is only named, and `assignee_id` gets a label and lets the user choose among the rows of `user.list`. The form does not say that `title` is a text of at most 200 characters, or that `due_on` is a date that may be left out. The command says that, and the renderer reads it there.

If the form left out `values`, the validator would answer `MISSING_INPUT`: the command needs `project_id`.

## 4. The whole document

```json
{
  "format": "vard-ui/1",
  "interface": { "id": "tasks_web", "name": "Tasks", "version": "1.0.0" },
  "service": { "id": "tasks", "version": "1.0.0" },
  "client": "web",
  "languages": ["en", "nb"],
  "start": "projects",
  "screens": {
    "projects": {
      "title": { "en": "Projects", "nb": "Prosjekter" },
      "root": "list",
      "components": {
        "list": {
          "type": "list",
          "view": "project.list",
          "columns": [{ "field": "name" }],
          "open": { "screen": "project", "params": { "project_id": { "field": "id" } } }
        }
      }
    },
    "project": {
      "title": "Tasks",
      "params": { "project_id": { "type": "uuid" } },
      "root": "page",
      "components": {
        "page": { "type": "group", "children": ["tasks", "new_task"] },
        "tasks": {
          "type": "list",
          "view": "task.list",
          "params": { "project_id": { "param": "project_id" } },
          "filters": ["status", { "param": "assignee_id", "label": "Assignee", "options": { "view": "user.list", "value": "id", "label": "name" } }],
          "columns": [{ "field": "title" }, { "field": "status" }, { "field": "assignee.name", "label": "Assignee" }]
        },
        "new_task": {
          "type": "form",
          "command": "task.create",
          "fields": [{ "input": "title" }, { "input": "due_on", "label": "Due" }],
          "values": { "project_id": { "param": "project_id" } }
        }
      }
    }
  }
}
```

## 5. When the service changes

Say that the service stops returning `status` from `task.list`. The interface is unchanged, but it is no longer valid:

```
UNKNOWN_FIELD /screens/project/components/tasks/columns/1/field
The view does not return "status". It has: id, version, title, due_on, cost, assignee_id, assignee.name, label.label, label.color.
```

Nothing is rendered from it until the column is taken out. This is the reason a validator is given both documents.

Most people do not write this JSON by hand. vard-ui-spec is a TypeScript language that writes it, with the names of the service known to the editor.
