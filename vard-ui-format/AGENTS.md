# Working in vard-ui-format

This repository is a standard: vard-ui/1, a format for the user interfaces of [vard/1](https://github.com/davidtoska/vard-format) services. **The goal is to freeze it at 1.0.0, with a public interface that never breaks:** the format, the test files, and what `src/index.d.ts` declares. Stability matters more than features. Judge every change by whether we can live with it for years.

- Work directly on `main`, without other branches. Never push a commit that fails `npm test`.
- The version is always the same as in vard-ui-spec, and both are released together. See `docs/releasing.md`.
- `spec/` is the authority. If the code disagrees with it, the code is wrong.
- vard/1 is the authority on the service. Nothing here may add to it or read it differently. Read it through the functions of vard-format.
- A change to a rule changes the text, the schema or validator, and the cases together. Run `npm test`, and `npm run lock` only after a deliberate change to the schema, the types or the cases.
- No dependencies but vard-format, and nothing about one framework, platform or generator.
- When in doubt, leave it out. A key can be added in 1.x, but never removed.
- `docs/` explains and never adds rules. `npm test` runs its examples.

## Never without a person's approval

- A key, a component or a value that says who may see or do something. The format has no rules about access.
- A place for code, markup, CSS or an address in a document.
- A change to `schema/lock.json` that is not a new test of an existing rule.
- From 1.0.0: a change to what a valid document shows.
