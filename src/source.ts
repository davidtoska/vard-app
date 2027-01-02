// What a file of an app does, and not what it says about it.

// A text or a template is matched first, so that `//` in an address is no comment. A regular
// expression stands where a value does, and can have a quote in it.
const PARTS =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|(?<=[(,=:[!&|?{};]\s*|\breturn\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+\/)|\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g;

/** The code of a TypeScript file without its comments. */
export const withoutComments = (code: string): string =>
  code.replace(PARTS, (_, kept: string | undefined) => kept ?? " ");
