import type { Ports } from "../gen/types.ts";

export interface RecordedAlert {
  recipient_id: string;
  channel: string;
  message: string;
  message_id: string;
}

export interface RecordedPayout {
  invoice_number: string;
  amount: string;
  currency: string;
  reference: string;
}

/** Standardporter for lokal kjøring. I tester kan egne stubs sendes inn til createTestApp. */
export function createLocalPorts() {
  const alerts: RecordedAlert[] = [];
  const payouts: RecordedPayout[] = [];
  let seq = 1;

  const ports: Ports = {
    NotificationPort: {
      sendAlert(input) {
        const message_id = `MSG-${String(seq++).padStart(5, "0")}`;
        alerts.push({ ...input, message_id });
        return { delivered: true, message_id };
      },
    },
    PaymentPort: {
      schedulePayout(input) {
        const reference = `PAY-${input.invoice_number}-${String(seq++).padStart(4, "0")}`;
        payouts.push({ ...input, reference });
        return { reference };
      },
    },
  };

  return { ports, alerts, payouts };
}
