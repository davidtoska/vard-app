# 3. Rendering

A *renderer* is whatever turns a document into screens: a generator that writes code, or a program that reads the document while it runs. This chapter says what every renderer does, so that the same document gives the same application.

A renderer **must** validate the document against the service before it uses it, and **must not** show anything from a document that is not valid. It talks to the service as [chapter 4 of vard/1](https://github.com/davidtoska/vard-format/blob/main/spec/4-http.md) describes.

## What a renderer never does

- It **must not** read a text or a value from the service as HTML, markup or code. Both are shown as plain text.
- It **must not** turn a value into an address that the user can follow, except the addresses of [files](#types) of the service itself.
- It **must not** decide who may do what. It shows what the document says, and the answer of the service.
- It **must not** store what a view returned for longer than the user is signed in.

## Screens

A screen is shown with its `title`, and with the menu from `navigation` when there is one. A renderer on a platform with addresses, such as a browser, **must** give each screen an address that holds its params, so that the user can come back to it and share it.

The language is the one in `languages` that fits the user best, and the first when none does.

In a group with `tabs`, what the user typed in a tab **must** be kept while the screen is open, also when another tab is shown.

## Views

A `list` and a `detail` send one request to their view when the screen is shown:

- `params` has the values from `params` of the component, and the filters that are set. A filter with `initial` is set from the first request.
- `sort_by` is the `sort` of a list. The renderer **may** let the user sort by other fields in the `sort_by` of the view.
- A `detail` asks for one row.

A component with a view is always in one of four states, and the user **must** be able to tell them apart:

| State | Shows |
|---|---|
| Waiting for the answer | That it is waiting |
| Rows | The rows |
| No rows | `empty` of a list, `missing` of a detail, or the renderer's own text |
| An error | [The error](#errors) |

While a view is asked again, because a filter changed or a command made it out of date, the rows already shown **may** stay, and the user **must** be able to tell that the view is waiting.

A list **must** let the user reach every row: while `page_info.has_more` is `true`, it offers the next page, and asks for it with `next_cursor`. When the next page cannot be read, the rows already shown **must** stay, and the error is shown with a way to try again.

A row of a list with `open` **must** be possible to open whatever its values are, also when its first column is empty.

A filter is an input for the param, as in a [form](#types), and with `options` the user chooses among rows as in a form field. When the user changes it, the list asks again from the first page.

A filter for a param that the view needs cannot be emptied. The renderer **must not** offer an empty choice. When the field is empty all the same, it **must not** ask the view, and shows that a value is needed.

A `detail` shows each item of its `rows` with the `title` and a label for each column. The rows are the ones the row has under the name of the relation: all of them, in the order the view gave them. When there are none, `empty` is shown, or the renderer's own text.

## Commands

A `form` and an `action` send one request to their command when the user asks for it.

- The body has the values from `values`, and the fields of a form.
- A field for an input with a `default`, and without `initial`, starts with the default: a switch is on or off, and a text field has the text.
- A `bool` input that may be left out, and has neither a `default` nor an `initial`, is left out until the user sets it.
- A field that started with a value from `initial`, and that the user emptied, is sent as `null` when the input may be `null`. Otherwise an empty field is left out when the input may be left out, and sent as `null` when it may not.
- While the request runs, the user **must not** be able to send it again.
- When the command has `idempotency` `optional` or `required`, the request has an `Idempotency-Key`. It is new each time the user asks, and the same when the renderer tries again after a failure in the network.
- An `action` or a `form` with `confirm` first shows that text when the user asks for the command, and only sends the request when the user agrees.

A renderer **may** check a field against the limits of its input before it sends, but the service decides.

When the command went well:

1. Every view on the screen that is in `invalidates` of the answer is asked again.
2. `after` is followed. With `"stay"`, a form is shown again with its first values. When they come from a row, they are the values of the row as it is after the views were asked again. With `"back"`, the screen the user came from is shown, or `start` when there is none.

Until the user types in a form, its fields follow the row: when the view is asked again, they show the new values.

## Values that are missing

A [value](1-format.md#values) can turn out to be `null` when the screen runs, such as the field `assignee_id` of a row without an assignee.

- A way with a `null` for a param is not offered.
- An `action` or a `form` with a `null` in `values` for an input that does not take `null` is shown, but cannot be used.
- An `initial` that is `null` gives an empty field.

## Errors

The service answers a failed request with a `code`, a `detail` and sometimes `errors` for single fields.

| Code | The renderer |
|---|---|
| `ValidationError` | Shows each message in `errors` at the field whose `input` is its `field`, and the others with the form |
| `Unauthorized` | Lets the user sign in. How is outside the format |
| `VersionConflict` | Says that the row has changed, and asks the views on the screen again |
| Any other | Shows `detail` to the user, where the request was made |

An error **must** be shown, and **must not** take away what the user has typed. A request that got no answer is shown as an error too, with a way to try again. So is an upload or a download of a file that failed.

A code that the command lists in its own `errors` is shown like any other. A renderer **must not** show the `code`, the `status` or other parts of the answer instead of `detail`.

## Types

The type of a field decides how it is shown, and the type of an input how it is filled in. Limits (`constraints`) come from the service.

| Type | Shown as | Filled in as |
|---|---|---|
| `string`, `email`, `uuid` | The text | A text field |
| `int`, `float`, `decimal` | The number, in the form of the user's language | A number field. A `decimal` is sent as text with its `scale` |
| `bool` | Yes or no | A switch, or one of three choices when it may be `null` |
| `date`, `timestamp` | The date, or the date and time in the user's time zone | A date field, or a date and time field |
| an enum | The [label](1-format.md#labels-for-enum-values) of the value | One of the values, by label |
| a field or an input with `choice_set` | The `label` of its option | One of the active options from `/options/{choice_set}`, by `label` |
| `json` | The JSON text | A text field that only accepts JSON |
| `file` | `filename`, with a way to download it when the row has its `id` | A file to upload to `/files/{command}/{input}`, of a type in `accept` |
| a list (`array`) | The values after each other | Values that can be added and removed |

- `null` is shown as nothing.
- A field with a choice set is shown as the label of its option in a list, in a detail and in `rows`.
- A field with [`options`](2-components.md#options) is filled in by choosing a row. The renderer asks the view, shows `label` and sends `value`, and **must** let the user reach every row.
- When the rows of `options`, or the options of a choice set, cannot be read, the error is shown at the field, with a way to try again. An empty list of choices **must** only be shown when there are none.
- A field that may be left out, or may be `null`, can be emptied.
- What the user typed for an `int`, a `float` or a `decimal` is only sent when it is a number written with digits: an optional `-`, then digits, and for a `float` and a `decimal` also one `.` or `,` with digits after it. Anything else is an error at the field, and nothing is sent. A field with only spaces is empty.
- A `timestamp` that the user did not change is sent back exactly as it was.

## The look

`layout`, `density`, `emphasis` and `tone` are followed as far as the screen allows. On a narrow screen `columns` may become `stack`, and a `table` may be shown as `cards`.

Every field has its label, and an icon is never the only sign of what a button does. The renderer's own words, such as the text of a button without `submit`, are in the language of the screen.
