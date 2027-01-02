import type { ProbeValuesHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProbeValuesHandler = (ctx) => ctx.input;
