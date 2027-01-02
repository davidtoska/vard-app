import type { ProbeAdminsOnlyHandler } from "../../../gen/types.ts";

// As described in vard-format/conformance/apps/planner/handlers.md.
export const handler: ProbeAdminsOnlyHandler = (ctx) => ctx.fail("NotForMembers");
