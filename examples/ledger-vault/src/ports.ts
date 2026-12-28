import { generateUuidV7 } from "@srv/sql";
import type { ServicePorts } from "../gen/handlers.js";

export function createDefaultPorts(): ServicePorts {
  return {
    ComplianceCheckPort: {
      async screenTransfer(input) {
        const isHighRisk = input.amount_cents >= 500_000_000;
        return {
          screening_ref: `SCR-${generateUuidV7().slice(0, 8).toUpperCase()}`,
          verdict: isHighRisk ? "review" : "clear",
          risk_score: isHighRisk ? 65 : 12,
          notes: isHighRisk
            ? "Enhanced review flagged for large transfer amount."
            : "Automated AML/sanctions screening passed.",
        };
      },
    },
    WireSettlementPort: {
      async executeWire(input) {
        return {
          settlement_ref: `WIRE-${input.reference_code}-${generateUuidV7().slice(0, 6).toUpperCase()}`,
          accepted: true,
          failure_reason: null,
        };
      },
    },
  };
}
