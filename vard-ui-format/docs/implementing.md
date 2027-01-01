# Writing a renderer

A renderer turns a vard-ui/1 document into screens. It can be a generator that writes code for one framework, or a program that reads the document while it runs. [Chapter 3](../spec/3-rendering.md) says what it must do. This page is advice.

## Read both documents

A renderer needs the interface and the service. The interface says what is on a screen. The service says what everything is: the type of each field, the limits of each input, the values of each enum, and which views a command makes out of date.

1. Validate with `validate(interface, service)`, and stop when it is not valid.
2. Send the browser only what it needs of the service: names and types. Never send policies, `where` conditions or fields that no view returns. They say how the service is protected.

## A component is a function of three things

Every component can be drawn from its own object, the row it may read, and the params of the screen. Nothing else is in scope, so a component can be generated and tested alone.

| Component | Reads from the service |
|---|---|
| `list`, `detail` | `viewFields(service, view)` for the type of each column, `viewRelations(service, view)` for the columns of `rows`, and the params of the view for filters |
| `form`, `action` | `commandInput(service, command)` from vard-format for the type and the limits of each input, and `idempotency` |
| an enum, anywhere | `types` for the values, and `enums` of the interface for the labels |

## Mistakes that are easy to make

- **Showing a text as HTML.** A title or a value from the service can hold `<script>`. Use what the framework has for plain text.
- **Hiding an error.** A view that answers `403` is in the state "an error", not "no rows".
- **Losing what the user typed.** A form that failed keeps its fields.
- **Sending `""` for an empty field.** An empty field is left out, or sent as `null`. A value that the user took away is sent as `null`, so that it is taken away in the service too. See [commands](../spec/3-rendering.md#commands).
- **Showing an empty field for an input with a default.** The field starts with the default, whatever its type.
- **Sending something that is not a number.** `1e3`, `0x10` and `12abc` are errors at the field, and never numbers. See [types](../spec/3-rendering.md#types).
- **Showing no choices when they could not be read.** That is an error with a way to try again, and not an empty list.
- **Converting a decimal to a float.** A `decimal` is text all the way, as in vard/1.
- **Deciding access in the renderer.** There is nothing in the documents to decide it with, and that is on purpose.

## When the standard is in the way

Whoever writes a renderer, a person or an AI, **must** open an issue in [vard-ui-format](https://github.com/davidtoska/vard-ui-format/issues) when the standard does not say what to do, says two things, or makes a screen impossible that a service plainly needs. Do not settle it in the renderer and move on: another renderer will settle it differently, and the same document then gives two applications.

- One issue for each round of work, with a heading for each finding. Look through the open issues first.
- Say the version, what the document was, and what the renderer did in the end.
- Say what you needed the standard to say. Do not decide the solution.
- Leave out everything from the application that is not needed: no names of people, no addresses and no data.

Nothing is changed in the standard because of one issue. They are gathered, and solved together.

## Saying that it conforms

There are no tests for renderers yet. Until there are, say which version of the standard the renderer follows, and which parts of chapter 3 it does not.
