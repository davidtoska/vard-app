# 5. Versions

## Before 1.0.0

Versions 0.x are drafts. Anything can change, also the structure of the document.

## From 1.0.0

`"format": "vard-ui/1"` stays the same for all of 1.x. The version of this repository says which edition of the standard it is. vard-ui-spec always has the same version, so a new number may come without changes here. The changelog then says so.

| Change | Example | Version |
|---|---|---|
| Clearer text, better error messages, more tests of existing rules | | patch, 1.0.1 |
| New optional keys, new warnings, new values where unknown ones were invalid | A new icon, a new component | minor, 1.1.0 |
| Anything that makes a valid document invalid, or changes what it shows | A stricter name rule | major, `vard-ui/2` |

This gives two promises:

1. An interface that is valid for a service in one 1.x version is valid for that service in all later ones, and shows the same.
2. A tool that meets something newer than itself says so. It rejects keys, components and icons it does not know, instead of showing a screen with something missing.

An interface can become invalid without a change here, when its *service* changes. That is the purpose: see [the service](1-format.md#the-service).

If the text, the schema, the validator and the tests disagree, the text is right and the others have a bug. The exception is a mistake in the text that nobody could have followed.

The same promises hold for the form of the test files, and for the functions and types that the JavaScript package exports. The wording of messages is not part of it, and neither are files that the package does not export.

## vard/1

vard-ui/1 builds on vard/1, and reads it through [vard-format](https://github.com/davidtoska/vard-format). A new 1.x version of vard/1 can add types and keys. This standard then says in a minor version how they are shown.

## Lock

[`schema/lock.json`](../schema/lock.json) holds checksums of the schema, of the types of the JavaScript package, and of the tests that validators are measured against. `npm test` fails when one of them changes without the lock, so no change is made by accident. `npm run lock` updates it.

From 1.0.0, a change to the lock needs a new minor version, except for new tests of existing rules.

## Before the freeze

1.0.0 is published when all of this is true:

1. vard/1 is frozen.
2. A real application has its interface written in the format, without a need to change it.
3. Two renderers that share no code show the same application from the same document.
4. The open questions in the [changelog](../CHANGELOG.md) are settled.
