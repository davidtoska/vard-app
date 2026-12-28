import type { ServicePorts } from "../gen/handlers.js";

export function createDefaultPorts(): ServicePorts {
  return {
    PaymentGatewayPort: {
      async charge({ reference, amount_cents }) {
        const accepted = amount_cents > 0 && !reference.startsWith("DECLINE:");
        return {
          transaction_id: `tx_${reference.replace(/[^a-zA-Z0-9_-]/g, "")}`,
          accepted,
        };
      },
    },
    TaxEnginePort: {
      async calculateTax({ subtotal_cents, country_code }) {
        const rateBps = country_code === "NO" ? 2500 : 2000;
        const tax_cents = Math.round((subtotal_cents * rateBps) / 10000);
        return { tax_cents, rate_bps: rateBps };
      },
    },
    ShippingCarrierPort: {
      async createShipment({ order_number, warehouse_code }) {
        return { tracking_code: `TRK-${warehouse_code}-${order_number}` };
      },
    },
    NotificationPort: {
      async sendEmail() {
        return { delivered: true };
      },
    },
  };
}
