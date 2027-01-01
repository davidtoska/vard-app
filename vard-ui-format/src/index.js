import { validate as validateService } from "vard-format";
import { checkRules } from "./rules.js";
import { checkStructure } from "./structure.js";

export { PARAM_TYPES, readableName, textIn, viewFields, viewRelations } from "./derive.js";
export { COMPONENT_TYPES, FORMAT, ICONS } from "./structure.js";

/**
 * Checks a parsed vard-ui/1 document against the vard/1 document of its service.
 * The rules only run on a document with the right structure, so fix those errors first.
 */
export function validate(doc, service) {
  let found = checkStructure(doc);
  if (found.length === 0) {
    const checked = validateService(service);
    if (checked.valid) found = checkRules(doc, service);
    else {
      const [first] = checked.errors;
      found = [
        {
          code: "INVALID_SERVICE",
          path: "",
          message: `The service is not a valid vard/1 document: ${first.code} ${first.path}: ${first.message}`,
        },
      ];
    }
  }
  found = found.map((d) => ({ severity: "error", ...d }));
  const errors = found.filter((d) => d.severity === "error");
  return {
    valid: errors.length === 0,
    errors,
    warnings: found.filter((d) => d.severity === "warning"),
  };
}
