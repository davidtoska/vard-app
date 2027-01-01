# The JavaScript package

`vard-ui-format` has a validator and the few calculations a renderer needs. Its only dependency is [vard-format](https://github.com/davidtoska/vard-format). It works in Node.js 22 and later, and in browsers that can import JSON modules.

## Validating

```js
import { readFileSync } from "node:fs";
import { validate } from "vard-ui-format";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { valid, errors, warnings } = validate(read("vard-ui.json"), read("vard.json"));
for (const { code, path, message } of [...errors, ...warnings]) {
  console.log(code, path, message);
}
```

`validate` takes the interface and the service. It accepts anything and never throws. `code` is from [chapter 4](../spec/4-rules.md) and can be relied on. The message is for people and may change. It lists what could have been written instead, and guesses at what was meant:

```
UNKNOWN_FIELD /screens/project/components/tasks/columns/0/field
The view does not return "tittle". It has: id, version, title, status. Did you mean "title"?
```

Mistakes in the structure are reported first. The other rules are only checked when there are none, and when the service is valid vard/1. A warning never makes a document invalid: `valid` is `true` when `errors` is empty.

## Working out the rest

These functions expect documents that `validate` has accepted.

| Function | Gives |
|---|---|
| `viewFields(service, view)` | The fields of one row of a view, by path, with their types. `assignee.name` is a field of a row that an include brings along, and is `nullable` when the reference is |
| `viewRelations(service, view)` | For each include of a view that is a relation to many rows of the row itself, by name: the fields of one of its rows, by path, as `viewFields` gives them. These are what [`rows`](../spec/2-components.md#rows) of a detail can show |
| `readableName(name)` | The label of something that has none: `due_on` gives `Due on` |
| `textIn(text, language, languages)` | A text in one language, or in the first when it lacks that one |

```js
import { readableName, textIn, viewFields, viewRelations } from "vard-ui-format";
import service from "vard-ui-format/conformance/validation/service.json" with { type: "json" };

Object.keys(viewFields(service, "user.list")); // id, name
Object.keys(viewFields(service, "project.get")); // id, name, private
Object.keys(viewRelations(service, "project.get")); // tasks
Object.keys(viewRelations(service, "project.get").tasks); // id, title, status, due_on, assignee.name, label.label
viewRelations(service, "user.list"); // {}
readableName("assignee.name"); // "Assignee name"
textIn({ en: "Tasks", nb: "Oppgaver" }, "de", ["en", "nb"]); // "Tasks"
```

`FORMAT`, `ICONS`, `COMPONENT_TYPES` and `PARAM_TYPES` are the fixed lists of the standard. The types `InterfaceDocument`, `Screen`, `Component`, `Value` and the others describe a valid document.

## Files

`vard-ui-format/schema` is the JSON Schema, for editors and other tools. `vard-ui-format/conformance/...` has the [test files](../conformance/README.md).
