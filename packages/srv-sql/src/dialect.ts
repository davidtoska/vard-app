export type SqlDialect = "sqlite" | "postgres";

const SAFE_IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

export function quoteIdent(ident: string): string {
  if (!SAFE_IDENT.test(ident)) {
    throw new Error(`Unsafe SQL identifier: "${ident}"`);
  }
  return `"${ident}"`;
}

export class ParamCollector {
  public readonly values: unknown[] = [];

  constructor(public readonly dialect: SqlDialect) {}

  add(value: unknown): string {
    this.values.push(value);
    return this.dialect === "postgres" ? `$${this.values.length}` : "?";
  }
}
