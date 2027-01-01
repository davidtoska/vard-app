# vard-ui/1

**A format for user interfaces, written for one [vard/1](https://github.com/davidtoska/vard-format) service.**

A vard-ui/1 document describes the screens of an application: what they show, in which order, with which labels, and how one screen leads to the next. It names the views and commands of a service, and a validator checks every name against that service. It has no code, no CSS and no rules about access.

> **The goal is to freeze this format.** At 1.0.0 the format, the test files and what the JavaScript package exports are locked. See [versions](spec/5-versioning.md).
>
> Status: 0.2.0, a draft. It always has the same version as vard-ui-spec, and both are frozen together. See the [changelog](CHANGELOG.md) for what is open.

| | Service | Interface |
|---|---|---|
| The format | [vard-format](https://github.com/davidtoska/vard-format): vard/1 | this repository: vard-ui/1 |
| The language people write | [vard-spec](https://github.com/davidtoska/vard-spec) | [vard-ui-spec](https://github.com/davidtoska/vard-ui-spec) |
| Builds on | Nothing | One vard/1 document |

## What it promises

1. **The dependency goes one way.** An interface names views, commands, fields and inputs of the service. vard/1 knows nothing about interfaces.
2. **It cannot open anything.** The service decides who may read and change what, for every request. A mistake in a screen can show a button that gives an error, but never something the caller may not see.
3. **It has no code, no markup and no CSS.** Components come from a closed list of seven. Choices about the look are few and have names, such as `"emphasis": "primary"`.
4. **A change in the service is noticed.** The validator reads both documents. If a view loses a field that a screen shows, the interface is no longer valid, and nothing is rendered from it.
5. **The same document gives the same application**, whatever renders it. A person or an AI can write the document, and the validator rejects what does not exist.

## A document

```json
{
  "format": "vard-ui/1",
  "interface": { "id": "tasks_web", "name": "Tasks", "version": "1.0.0" },
  "service": { "id": "tasks", "version": "1.0.0" },
  "client": "web",
  "languages": ["en"],
  "start": "projects",
  "screens": {
    "projects": {
      "title": "Projects",
      "root": "list",
      "components": {
        "list": { "type": "list", "view": "project.list", "columns": [{ "field": "name" }] }
      }
    }
  }
}
```

## Read

| | |
|---|---|
| [Introduction](docs/introduction.md) | A small interface, built step by step |
| [1. The format](spec/1-format.md) | The document, texts, screens and values |
| [2. Components](spec/2-components.md) | `list`, `detail`, `form`, `action`, `group`, `text` and `link` |
| [3. Rendering](spec/3-rendering.md) | What every renderer does with a document |
| [4. Rules](spec/4-rules.md) | The codes of the validator |
| [5. Versions](spec/5-versioning.md) | What may change, and when it is frozen |
| [The JavaScript package](docs/validator.md) | The validator, and what a renderer needs |
| [Writing a renderer](docs/implementing.md) | Advice |
| [Tests for validators](conformance/README.md) | 204 cases, for a validator in any language |

## Use

```sh
npm install --save-exact github:davidtoska/vard-ui-format#v0.2.0
```

Before 1.0.0 any version can change the format, so keep to an exact one.

```js
import { validate } from "vard-ui-format";

const { valid, errors, warnings } = validate(interfaceDocument, serviceDocument);
```

## Work on it

```sh
npm test       # the cases, and that the text, the schema and the validator agree
npm run lock   # after a deliberate change to the schema, the types or the cases
```

A change to the standard changes the text, the schema or the validator, and the cases, all in the same commit. New versions are made as described in [releasing](docs/releasing.md).

This repository does not contain a language for writing interfaces by hand, or a renderer. They have their own repositories, and build on this one.

Report security problems privately, through **Security → Report a vulnerability** on GitHub.

## License

[MIT](LICENSE)
