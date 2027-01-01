# Changelog

vard-ui-format and vard-ui-spec always have the same version.

## 0.2.0 (2027-01-01)

Decided after five interfaces were written with 0.1.0. Each addition was missed in at least two of them. The standard now has a validator with 40 codes, and 204 cases for validators.

### The format

- **A filter can be more than a name.** An item of `filters` is the name of a param, as before, or an object with `param`, and an optional `label`, `options` and `initial`. `options` is the same object as in a form field.
- A param the view needs can be a filter, when the filter has `initial`. The user cannot empty such a filter.
- A `uuid` filter without `options` gives the warning `NO_OPTIONS`, also when it is only a name.
- `PARAM_TWICE` is also given when two filters name the same param.
- **`rows` of a detail** shows the rows that the view brings along through an include of a relation to many rows: `relation`, `columns`, and an optional `title` and `empty`. The new code `UNKNOWN_RELATION` is given when the view has no such include, and `RELATION_TWICE` when a relation is named twice.
- **`confirm` of a form**, as an action has.
- The sentence that the children of a group can read the row of the group is removed. A group never has a row.

### Rendering

Chapter 3 now says what it left to the renderer:

- A field for an input with a `default` starts with the default. A `bool` that may be left out and has none is left out until the user sets it.
- A value from `initial` that the user emptied is sent as `null` when the input may be `null`.
- With `"stay"`, the first values of a form are those of the row as it is after the views were asked again, and the fields follow the row until the user types.
- A row with `open` can be opened whatever its values are.
- A field with a choice set is shown as the label of its option.
- Options that cannot be read are an error with a way to try again, and so are a next page, an upload and a download. The rows already shown stay.
- While a view is asked again, the rows may stay, and the user can tell that it is waiting.
- What the user typed in a tab is kept when another tab is shown.
- Only a number written with digits is sent as a number.
- A `timestamp` that the user did not change is sent back exactly as it was.
- A filter with `initial` is sent from the first request, and a filter for a needed param is never sent empty.

### The validator and the package

- `viewRelations(service, view)` gives the fields of the rows of each relation to many that a view brings along.
- `UNKNOWN_FIELD` for a path through a relation to many rows, such as `comments.body`, says that it is a relation to many rows, and that a detail shows them with `rows`.
- A value that is neither of the types it can be, such as a number as a filter, is told both: "Must be string or object".
- The service of the cases has the relation `tasks` of a project, the view `project.get` that brings them along, and the param `assignee_id` of `task.list`. The base document has the screen `overview`, with `rows` and filters as objects. No case of 0.1.0 is changed.

### Open questions

These are not settled, and each should be settled by building a real interface.

1. **What the caller may do.** A screen cannot hide a button that will only give an error, since the format has no rules about access. The service could answer what a caller may do, and a renderer could ask.
2. **Conditions**, such as a field that is only shown when another has a value.
3. **A value for now or today**, and **a value for the caller**, such as the tasks of the user who is signed in.
4. **The output of a command**, shown where the user is.
5. **A title with a value in it**, such as the name of the project the screen shows.
6. **A file shown as a picture.** A `file` is shown as a name to download.
7. **The total of a list.**
8. **Options that depend on another field** of the same form.
9. **Managing the options of a choice set.** A screen can use the options, but not change them.
10. **A component that reads the row of another.** `rows` shows the rows that the view of a detail brings along. A list beside a detail still cannot read its row.
11. **The renderer's own words**, such as the text of a button without `submit`. A document cannot change them.
12. **Tests for renderers.** The cases here test validators. Nothing tests that two renderers show the same.
13. **Themes** for colours and fonts, and **slots** for a component written by hand.
14. **A file the user did not touch.** A field for a file cannot start with a value. When the input must be sent and may be `null`, a form that changes another field sends `null`, and the stored file is removed.
15. **A filter for a param with a default.** Without `initial` it starts empty and is not sent, so the service uses a default that the user cannot see.
16. **Emptying a field that started with a default.** It is left out, and the service fills in the default again. Only a value from `initial` is sent as `null`.
17. **An option that is archived, or cannot be read.** A field with a choice set is shown as the label of its option. Nothing says what is shown when the client does not get the option.
18. **Numbers the text does not cover**: a decimal with more digits than its scale, and an integer too large to be exact.

## 0.1.0 (2027-01-01)

The first version: the text of the standard in five chapters, the JSON Schema, a validator with 38 codes, and 137 cases for validators.

- A document is for one service and one client, with texts in the languages it lists.
- A screen has params with types, and a flat list of components with ids.
- Seven components: `list`, `detail`, `form`, `action`, `group`, `text` and `link`.
- A value comes from a param of the screen, a field of a row, the output of a command, or is fixed. Its type must fit what it is given to.
- A form field can start with a value (`initial`), and can let the user choose among the rows of a view (`options`).
- Labels for the values of enums.
- A closed list of 30 icons.
- Chapter 3 says what every renderer does: the four states of a view, pages, what is sent to a command, what follows it, errors, and how each type is shown and filled in.

### Since the first draft

- `UNKNOWN_VIEW` and `UNKNOWN_COMMAND` only suggest what the client may use.
- A text that is empty in one language is reported as empty, and not as having the wrong type.
- A param with a type that does not exist gets one error, and no second one about its value.
- `docs/releasing.md`, and a CI of its own.

### Open questions

These are not settled, and each should be settled by building a real interface.

1. **What the caller may do.** A screen cannot hide a button that will only give an error, since the format has no rules about access. The service could answer what a caller may do, and a renderer could ask.
2. **Rows of a relation to many** that a view brings along, such as the lines of an order. Today they are a list of their own, with a view of their own.
3. **A component that reads the row of another**, such as a list of the tasks of the user that a detail shows.
4. **Options that depend on another field** of the same form.
5. **A title with a value in it**, such as the name of the project the screen shows.
6. **Images.** A `file` is shown as a name to download, never as a picture.
7. **The renderer's own words**, such as the text of a button without `submit`. A document cannot change them.
8. **Slots** for a component written by hand, and **themes** for colours and fonts.
9. **Tests for renderers.** The cases here test validators. Nothing tests that two renderers show the same.
10. **Managing the options of a choice set.** A screen can use the options, but not change them.
11. **A param the view needs, set by the user**, and a value for now or today. A label for a filter, and a filter that chooses among rows.
12. **The output of a command**, shown where the user is.
13. **Emptying a stored value.** An empty field is left out, and never sent as `null`.
14. **The row of a group.** Chapter 2 says that the children of a group can read it, and no group can have one.
15. **What chapter 3 leaves to the renderer**: the first values of a form when the row has changed, how a row is opened, what a hidden tab keeps, and how an input with a choice set is shown in a list.
