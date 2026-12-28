import type { SrvSpec } from "@srv/format";
import { generateDDL } from "@srv/sql";
import { GENERATED_HEADER } from "./util.js";

/** The DDL as a module: unlike a .sql file it follows the app through tsc. */
export function emitSchema(spec: SrvSpec): string {
  return `${GENERATED_HEADER}export const SQLITE_DDL = ${JSON.stringify(generateDDL(spec, "sqlite"))};
export const POSTGRES_DDL = ${JSON.stringify(generateDDL(spec, "postgres"))};
`;
}
