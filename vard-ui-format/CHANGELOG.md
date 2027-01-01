# Changelog

vard-ui-format and vard-ui-spec always have the same version.

## 0.1.0 (2026-12-31)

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
