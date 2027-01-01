import type { Ports } from "../gen/types.ts";

/** Porter for lokal kjøring og tester. De husker hva de ble bedt om. */
export function createLocalPorts(decline = false) {
  const sms: { to: string; text: string }[] = [];
  const charges: { amount: string; reference: string }[] = [];
  const ports: Ports = {
    PaymentGateway: {
      charge(input) {
        charges.push({ amount: input.amount, reference: input.reference });
        return { approved: !decline, transaction_id: decline ? null : `TX-${charges.length}` };
      },
    },
    Sms: {
      send(input) {
        sms.push(input);
        return { sent: true };
      },
    },
  };
  return { ports, sms, charges };
}
