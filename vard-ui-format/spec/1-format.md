# 1. The format

A vard-ui/1 document is a JSON object that describes the screens of one application. It is written for one [vard/1](https://github.com/davidtoska/vard-format) document, called *the service* here, and for one of its clients. The words **must**, **must not** and **may** say what a validator and a [renderer](3-rendering.md) have to do.

A document names views, commands, fields, params and inputs of the service. It never describes them again: the type of a field, its limits and who may read it are in the service, and are read from there.

## Parts

| Key | Required | Meaning |
|---|---|---|
| `format` | yes | Always `"vard-ui/1"`, also for later 1.x versions |
| `interface` | yes | `id`, `name`, `version` and an optional `description` of the interface itself |
| `service` | yes | The `id` and the `version` of the service it was written for |
| `client` | yes | The client of the service that this interface is |
| `languages` | yes | The languages of the [texts](#texts). The first is the one every text has |
| `start` | yes | The first screen |
| `navigation` | no | The menu: screens that can be opened from everywhere |
| `enums` | no | [Labels](#labels-for-enum-values) for the values of enums |
| `screens` | yes | The [screens](#screens), by name |

```json
{
  "format": "vard-ui/1",
  "interface": { "id": "tasks_web", "name": "Tasks", "version": "1.0.0" },
  "service": { "id": "tasks", "version": "1.0.0" },
  "client": "web",
  "languages": ["en", "nb"],
  "start": "projects",
  "navigation": [{ "screen": "projects", "label": { "en": "Projects", "nb": "Prosjekter" }, "icon": "folder" }],
  "screens": {
    "projects": {
      "title": { "en": "Projects", "nb": "Prosjekter" },
      "root": "list",
      "components": {
        "list": { "type": "list", "view": "project.list", "columns": [{ "field": "name" }] }
      }
    }
  }
}
```

A key that is not described here is an error, at every level. A document has no place for code, markup, CSS, conditions or rules about access.

## The service

`service.id` **must** be the `id` of the service the document is checked against. A different `version` gives a warning, since the rules below are checked again against the service as it is.

`client` **must** be a client of the service, and every view and command the document names **must** list that client. One document is one client. An application for two clients has two documents.

A document says nothing about who may see or do what. The service decides that for every request. A screen that names something the caller may not use shows what the service answers, see [errors](3-rendering.md#errors).

## Names

The `id` of the interface, the names of screens and params, and the ids of components are `snake_case`: a lower case letter, then lower case letters, digits and `_`, at most 60 characters. Views, commands, fields, params of views, inputs, outputs and enums are named exactly as in the service.

## Texts

A text is shown to the user. It is a string, or an object with one string for each language:

```json
"title": { "en": "Tasks", "nb": "Oppgaver" }
```

- A language is a tag such as `en` or `nb-NO`, and **must** be in `languages`.
- A string alone is the text in every language.
- An object **must** have the first language. A language it lacks gives a warning, and the first language is shown instead.
- A text is never empty, and is plain text. It **must not** be read as HTML or any other markup.

A label that is left out is made from the name it belongs to: `.` and `_` become spaces, and the first letter becomes a capital. `due_on` gives `Due on`, and `assignee.name` gives `Assignee name`.

### Labels for enum values

`enums` gives the texts for the values of the enums of the service. A value without a text is shown as it is written.

```json
"enums": { "TaskStatus": { "todo": { "en": "To do", "nb": "Ikke startet" }, "done": "Done" } }
```

## Screens

| Key | Required | Meaning |
|---|---|---|
| `title` | yes | A text |
| `params` | no | The values the screen is opened with, by name |
| `root` | yes | The id of the component the screen starts with |
| `components` | yes | The [components](2-components.md) of the screen, by id |

**The components of a screen are one flat list.** They refer to each other by id, starting from `root`. Each component is used in exactly one place, so the screen is a tree. A flat list is easy to compare between two versions, and easy for a tool to write one part of.

A param has a `type`: `uuid`, `string`, `int`, `bool`, `date`, `timestamp`, `email` or the name of an enum of the service. Its value is written as in the [types](https://github.com/davidtoska/vard-format/blob/main/spec/1-format.md#types) of vard/1.

```json
"params": { "project_id": { "type": "uuid" } }
```

`start` names a screen without params. `navigation` is a list of `screen`, `label` and an optional [`icon`](2-components.md#icons), and can only name screens without params.

## Values

A value says where something comes from. It is an object with exactly one key:

| Value | Is | Can be read |
|---|---|---|
| `{ "param": "project_id" }` | A param of the screen | Everywhere in the screen |
| `{ "field": "id" }` | A field of a row | Where there is [a row](2-components.md#the-row) |
| `{ "output": "task_id" }` | A field of the output of a command | In the `after` of that command |
| `{ "value": "done" }` | A fixed JSON value | Everywhere |

A field is named by its path in the row of a view: `title`, or `assignee.name` for a field of a row that an `include` brings along. The rows of a relation to many rows are not fields of the row. A detail shows them with [`rows`](2-components.md#rows).

Every value is given to something with a type: a param of a view, an input of a command or a param of a screen.

- A param, a field or an output **must** have the same `type` as what it is given to, and both or neither are lists (`array`).
- A fixed value **must** be a valid value for what it is given to, with its limits. `null` is only valid where `nullable` is `true`.
- Nothing can be given to a `file` input. The user uploads the file in a form.

Whether a value is `null` is not known before the screen runs. See [values that are missing](3-rendering.md#values-that-are-missing).

## Ways

A way leads to another screen, and gives a value to every param the screen has:

```json
{ "screen": "task", "params": { "task_id": { "field": "id" } } }
```
