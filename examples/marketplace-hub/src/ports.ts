import type { ServicePorts } from "../gen/handlers.js";

export function createDefaultPorts(): ServicePorts {
  return {
    NotificationPort: {
      async sendEmail(input) {
        console.info(`[NotificationPort] sendEmail to=${input.to} subject="${input.subject}"`);
        return { accepted: true };
      },
    },
  };
}
