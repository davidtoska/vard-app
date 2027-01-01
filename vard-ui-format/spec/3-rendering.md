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

## Views

A `list` and a `detail` send one request to their view when the screen is shown:

- `params` has the values from `params` of the component, and the filters that are set.
- `sort_by` is the `sort` of a list. The renderer **may** let the user sort by other fields in the `sort_by` of the view.
- A `detail` asks for one row.

A component with a view is always in one of four states, and the user **must** be able to tell them apart:

| State | Shows |
|---|---|
| Waiting for the answer | That it is waiting |
| Rows | The rows |
| No rows | `empty` of a list, `missing` of a detail, or the renderer's own text |
| An error | [The error](#errors) |

A list **must** let the user reach every row: while `page_info.has_more` is `true`, it offers the next page, and asks for it with `next_cursor`.

A filter is an input for the param, as in a [form](#types). When the user changes it, the list asks again from the first page.

## Commands

A `form` and an `action` send one request to their command when the user asks for it.

- The body has the values from `values`, and the fields of a form.
- A field the user left empty is left out when the input may be left out. Otherwise it is sent as `null`.
- While the request runs, the user **must not** be able to send it again.
- When the command has `idempotency` `optional` or `required`, the request has an `Idempotency-Key`. It is new each time the user asks, and the same when the renderer tries again after a failure in the network.
- An `action` with `confirm` first shows that text, and only runs when the user agrees.

A renderer **may** check a field against the limits of its input before it sends, but the service decides.

When the command went well:

1. Every view on the screen that is in `invalidates` of the answer is asked again.
2. `after` is followed. With `"stay"`, a form is shown again with its first values. With `"back"`, the screen the user came from is shown, or `start` when there is none.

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

An error **must** be shown, and **must not** take away what the user has typed. A request that got no answer is shown as an error too, with a way to try again.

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
| an input with `choice_set` | | One of the active options from `/options/{choice_set}`, by `label` |
| `json` | The JSON text | A text field that only accepts JSON |
| `file` | `filename`, with a way to download it when the row has its `id` | A file to upload to `/files/{command}/{input}`, of a type in `accept` |
| a list (`array`) | The values after each other | Values that can be added and removed |

- `null` is shown as nothing.
- A field with [`options`](2-components.md#options) is filled in by choosing a row. The renderer asks the view, shows `label` and sends `value`, and **must** let the user reach every row.
- A field that may be left out, or may be `null`, can be emptied.

## The look

`layout`, `density`, `emphasis` and `tone` are followed as far as the screen allows. On a narrow screen `columns` may become `stack`, and a `table` may be shown as `cards`.

Every field has its label, and an icon is never the only sign of what a button does. The renderer's own words, such as the text of a button without `submit`, are in the language of the screen.
