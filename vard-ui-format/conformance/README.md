# Tests for validators

These tests answer one question: does a validator follow the standard? They do not depend on a language.

| File | Holds |
|---|---|
| `validation/service.json` | A vard/1 document: the service |
| `validation/base.json` | A valid vard-ui/1 document for that service |
| `validation/cases.json` | Changes to the two, and what each must give |

A case is an object:

| Key | Meaning |
|---|---|
| `name` | What the case is about |
| `patch` | A [JSON Patch](https://www.rfc-editor.org/rfc/rfc6902) for `base.json`, with `add`, `replace` and `remove` |
| `service` | A patch for `service.json`. Left out when the service is unchanged |
| `expect` | `null` when the result has no errors and no warnings. Otherwise the `severity`, `code` and `path` of the one finding |
| `more` | `true` when the mistake rightly breaks other rules too. The finding in `expect` must then be among those reported |

For each case, apply the patches, validate, and compare. The message is not part of the test.

```js
import { validate } from "vard-ui-format";
import base from "vard-ui-format/conformance/validation/base.json" with { type: "json" };
import service from "vard-ui-format/conformance/validation/service.json" with { type: "json" };

validate(base, service); // { valid: true, errors: [], warnings: [] }
```

A validator can say that it *conforms to vard-ui/1 as of version x.y.z* when every case in that version gives what it expects.

The cases with a `service` patch are the ones that show why the format exists: the interface is unchanged, the service has changed, and the validator says what no longer fits.

There are no tests for renderers yet. See the open questions in the [changelog](../CHANGELOG.md).
