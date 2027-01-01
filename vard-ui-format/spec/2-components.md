# 2. Components

A component has a `type` from this list. There are no other types, and a document cannot define new ones.

| `type` | Shows |
|---|---|
| [`list`](#list) | The rows of a view |
| [`detail`](#detail) | One row of a view, with a label for each field |
| [`form`](#form) | A command, with fields the user fills in |
| [`action`](#action) | A command, as one button |
| [`group`](#group) | Other components |
| [`text`](#text) | A text |
| [`link`](#link) | A way to another screen |

## The row

A `list` and a `detail` each read a view, and so have rows. A field of the row can be read:

- in `open` of the list,
- in the components that a list names in `row_actions`, and that a detail names in `actions`.

Nowhere else is there a row. A component beside a detail, in the same group, cannot read its fields. The rows that a detail shows with [`rows`](#rows) are only shown: nothing can read their fields.

## Views in a component

A `list`, a `detail` and the [`options`](#options) of a form field or a filter name a `view` and give its params values:

```json
{ "type": "list", "view": "task.list", "params": { "project_id": { "param": "project_id" } }, "columns": [{ "field": "title" }] }
```

Every param the view needs **must** have a value in `params`. In a list it can instead be a [filter](#filters) that starts with a value. A param is needed when it is neither `optional` nor has a `default`.

## list

| Key | Required | Meaning |
|---|---|---|
| `view` | yes | The view |
| `params` | no | Values for params of the view |
| `filters` | no | The [filters](#filters): params of the view that the user may set |
| `columns` | yes | The fields to show, in order: `field` and an optional `label` |
| `sort` | no | The order to ask for: a list of `field` and `dir` (`asc` or `desc`) |
| `layout` | no | `table` (default) or `cards` |
| `density` | no | `normal` (default) or `compact` |
| `open` | no | The [way](1-format.md#ways) a row leads |
| `row_actions` | no | Ids of components shown with each row |
| `empty` | no | The text when there are no rows |

- Every `field` in `sort` **must** be in the `sort_by` of the view.
- `row_actions` can name a `form`, an `action` and a `link`.

### filters

A filter is a param of the view that the user may set. It is the name of the param, or an object:

```json
"filters": [
  "status",
  { "param": "assignee_id", "label": { "en": "Assignee", "nb": "Ansvarlig" }, "options": { "view": "user.list", "value": "id", "label": "name" } },
  { "param": "project_id", "initial": { "param": "project_id" }, "options": { "view": "project.list", "value": "id", "label": "name" } }
]
```

| Key | Required | Meaning |
|---|---|---|
| `param` | yes | The param of the view |
| `label` | no | A text. Without it the label is made from the name |
| `options` | no | Rows to choose from, as the [`options`](#options) of a form field. `value` **must** have the type of the param |
| `initial` | no | The [value](1-format.md#values) the filter starts with: a param of the screen, or a fixed value |

- A param **must not** be named by two filters, or be a filter and have a value in `params`.
- An empty filter is not sent.
- A param the view needs can be a filter only when the filter has `initial`. The user cannot empty such a filter.
- `initial` **must** fit the param, as every value does. It cannot read a field or an output: a filter is there before any row and any command.
- A `uuid` filter without `options`, for a param without a `choice_set`, gives a warning: the user would have to type the id.

## detail

| Key | Required | Meaning |
|---|---|---|
| `view` | yes | The view |
| `params` | no | Values for params of the view |
| `fields` | yes | The fields to show, in order: `field` and an optional `label` |
| `rows` | no | Tables of [rows](#rows) that the view brings along with the row |
| `actions` | no | Ids of components shown with the row |
| `missing` | no | The text when there is no row |

A detail shows the first row the view returns. `actions` can name a `form`, an `action` and a `link`.

### rows

Each item of `rows` is a table of the rows that the view brings along with the row, through an `include` of a relation to many rows. Here it is the tasks of a project:

```json
{
  "type": "detail",
  "view": "project.get",
  "params": { "project_id": { "param": "project_id" } },
  "fields": [{ "field": "name" }],
  "rows": [
    {
      "relation": "tasks",
      "title": "Due first",
      "columns": [{ "field": "title" }, { "field": "assignee.name", "label": "Assignee" }],
      "empty": "No tasks yet."
    }
  ]
}
```

| Key | Required | Meaning |
|---|---|---|
| `relation` | yes | An include of the view that is a relation to many rows |
| `title` | no | A text above the rows |
| `columns` | yes | The fields of the related rows to show, in order: `field` and an optional `label` |
| `empty` | no | The text when there are no rows |

- `relation` **must** be a relation of the row itself, and not of a row that an include brings along. A relation is named once in the `rows` of a detail.
- A field in `columns` is named by its path in one of the related rows: `title`, or `assignee.name` for a field of a row or of an option that the include itself brings along.
- All the rows the view returned are shown, in the order the view gave them. There are no pages, no filters, no order to choose and no actions on these rows. A table that needs them is a `list` with a view of its own.

## form

| Key | Required | Meaning |
|---|---|---|
| `command` | yes | The command |
| `title` | no | A text above the fields |
| `fields` | yes | The inputs the user fills in, in order |
| `values` | no | Values for the inputs the user does not fill in |
| `submit` | no | The text of the button |
| `confirm` | no | A text the user must agree to before the command runs |
| `emphasis` | no | `normal` (default), `primary` or `danger` |
| `after` | no | What follows when the command went well |

A field has:

| Key | Required | Meaning |
|---|---|---|
| `input` | yes | The input of the command |
| `label` | no | A text |
| `help` | no | A text that explains the field |
| `initial` | no | The [value](1-format.md#values) the field starts with |
| `options` | no | Rows to choose from |

- The type of an input, its limits and whether it may be left out come from the command. They are not written here.
- The input of a command includes `expected_version` when its target has `check_version`.
- Every input the command needs **must** be in `fields` or in `values`, and no input in both or twice.
- An input with a `choice_set` offers the options of that set, which **must** list the client.

### options

`options` lets the user choose among the rows of a view, instead of typing a value:

```json
{ "input": "assignee_id", "options": { "view": "user.list", "value": "id", "label": "name" } }
```

| Key | Required | Meaning |
|---|---|---|
| `view` | yes | The view |
| `params` | no | Values for params of the view |
| `value` | yes | The field that is sent. It **must** have the type of the input |
| `label` | yes | The field that is shown |

When the input is a list, the user may choose several rows. A [filter](#filters) can have `options` too, and `value` then has the type of its param.

A `uuid` input in `fields` without `options` and without a `choice_set` gives a warning: the user would have to type the id.

## action

| Key | Required | Meaning |
|---|---|---|
| `command` | yes | The command |
| `label` | yes | The text of the button |
| `icon` | no | An [icon](#icons) |
| `values` | no | Values for the inputs |
| `confirm` | no | A text the user must agree to before the command runs |
| `emphasis` | no | `normal` (default), `primary` or `danger` |
| `after` | no | What follows when the command went well |

Every input the command needs **must** have a value in `values`.

### after

`after` is one of:

| `after` | After the command |
|---|---|
| `"stay"` (default) | The screen stays |
| `"back"` | The screen the user came from is shown |
| a [way](1-format.md#ways) | Another screen is shown. Its params can read the output of the command |

## group

| Key | Required | Meaning |
|---|---|---|
| `children` | yes | Ids of the components, in order |
| `title` | no | A text above them |
| `layout` | no | `stack` (default), `columns` or `tabs` |

With `tabs`, each child **must** be a `group` with a `title`, which names the tab.

## text

| Key | Required | Meaning |
|---|---|---|
| `text` | yes | The text |
| `tone` | no | `normal` (default), `muted` or `warning` |

## link

| Key | Required | Meaning |
|---|---|---|
| `label` | yes | The text |
| `icon` | no | An [icon](#icons) |
| `to` | yes | The [way](1-format.md#ways) |

## Icons

An icon is named by what it means, and the renderer decides how it is drawn:

`add`, `archive`, `back`, `calendar`, `check`, `close`, `delete`, `download`, `edit`, `file`, `filter`, `folder`, `forward`, `home`, `info`, `link`, `list`, `lock`, `mail`, `more`, `phone`, `refresh`, `search`, `settings`, `star`, `time`, `upload`, `user`, `users`, `warning`.

An icon never stands alone: the `label` is always there for the user, shown or read aloud.

## Choices about the look

`layout`, `density`, `emphasis` and `tone` are the only choices a document makes about the look. Each has a short list of named values. Colours, fonts, sizes and distances belong to the renderer.
