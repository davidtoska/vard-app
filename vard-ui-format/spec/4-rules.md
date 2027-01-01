# 4. Rules

A validator reports each mistake with a code from this chapter, the place as a [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901) into the interface document, and a message for people. Codes are stable. Messages are not.

A validator is given two documents: the interface, and the service. An error makes the interface invalid. A warning does not.

The structure is checked first. The other rules are only checked when it is right, and when the service is a valid vard/1 document.

## Structure

| Code | Meaning |
|---|---|
| `SCHEMA` | The document does not follow the [JSON Schema](../schema/vard-ui-1.schema.json) |
| `UNKNOWN_KEY` | A key is not part of the format |
| `UNSUPPORTED_FORMAT` | `format` is something else than `vard-ui/1` |

## The service

| Code | Meaning |
|---|---|
| `INVALID_SERVICE` | The service is not a valid vard/1 document |
| `SERVICE_MISMATCH` | `service.id` is not the `id` of the service |
| `UNKNOWN_CLIENT` | The service has no such client |
| `UNKNOWN_VIEW` | The service has no such view |
| `UNKNOWN_COMMAND` | The service has no such command |
| `NOT_FOR_CLIENT` | The view, the command or the choice set of an input does not list the client |

## Views

| Code | Meaning |
|---|---|
| `UNKNOWN_FIELD` | The view does not return the field, or the rows of the relation do not have it |
| `UNKNOWN_RELATION` | `rows` names something that is not an include of a relation to many rows of the view |
| `UNKNOWN_SORT` | The field is not in the `sort_by` of the view |
| `UNKNOWN_PARAM` | The view or the screen has no such param |
| `MISSING_PARAM` | A param that is needed has no value, or is a filter without `initial` |
| `RELATION_TWICE` | A relation is named more than once in the `rows` of a detail |
| `PARAM_TWICE` | A param is both a filter and given a value, or is named by two filters |

## Commands

| Code | Meaning |
|---|---|
| `UNKNOWN_INPUT` | The command has no such input |
| `MISSING_INPUT` | An input the command needs is neither a field nor given a value |
| `INPUT_TWICE` | An input is set more than once |
| `UNKNOWN_OUTPUT` | The command has no such output |

## Values

| Code | Meaning |
|---|---|
| `ROW_NEEDED` | A value reads a field where there is no [row](2-components.md#the-row), such as the `initial` of a filter |
| `OUTPUT_NEEDED` | A value reads an output outside `after` |
| `WRONG_TYPE` | A value has another type than what it is given to, or is given to a file |
| `WRONG_VALUE` | A fixed value is not valid for what it is given to |
| `UNKNOWN_TYPE` | A param of a screen has a type it cannot have |

## Screens and components

| Code | Meaning |
|---|---|
| `UNKNOWN_SCREEN` | There is no such screen |
| `START_PARAMS` | The first screen has params |
| `UNKNOWN_COMPONENT` | The screen has no component with that id |
| `COMPONENT_REUSED` | A component is used in more than one place |
| `WRONG_COMPONENT` | `row_actions` or `actions` names something else than a form, an action or a link |
| `TITLE_NEEDED` | A child of a group with `tabs` is not a group with a title |

## Texts

| Code | Meaning |
|---|---|
| `UNKNOWN_LANGUAGE` | A text has a language that is not in `languages` |
| `MISSING_TEXT` | A text lacks the first language |
| `UNKNOWN_ENUM` | `enums` names an enum the service does not have |
| `UNKNOWN_ENUM_VALUE` | `enums` names a value the enum does not have |

## Warnings

| Code | Meaning |
|---|---|
| `SERVICE_VERSION` | The service has another version than the interface was written for |
| `MISSING_TRANSLATION` | A text lacks one of the other languages |
| `NO_OPTIONS` | The user must type a UUID, in a form or in a filter |
| `UNUSED_COMPONENT` | Nothing shows the component |
| `UNREACHABLE_SCREEN` | Nothing leads to the screen |

`UNUSED_COMPONENT` and `UNREACHABLE_SCREEN` are only reported for a document without errors, since they often follow from one.
