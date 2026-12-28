import type { InsuranceVerifyPort, ServicePorts } from "../gen/handlers.js";

/**
 * Default InsuranceVerifyPort implementation for local development.
 * Production deployments swap in a real EDI 270/271 eligibility gateway.
 */
export function createStubInsuranceVerifyPort(): InsuranceVerifyPort {
  return {
    async verifyEligibility(input) {
      if (input.member_id.startsWith("DENY-")) {
        return {
          eligible: false,
          copay_cents: 0,
          reference_code: `VER-DENY-${input.member_id}`,
          reason: "Coverage inactive for requested service date.",
        };
      }
      return {
        eligible: true,
        copay_cents: 2500,
        reference_code: `VER-${input.payer_name.slice(0, 4).toUpperCase()}-${input.member_id}`,
        reason: null,
      };
    },
  };
}

export function createDefaultPorts(): ServicePorts {
  return {
    InsuranceVerifyPort: createStubInsuranceVerifyPort(),
  };
}
