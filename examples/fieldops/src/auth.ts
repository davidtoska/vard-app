import { type Authenticate, Problem } from "../gen/app.ts";

// Hvem ringer? Kun for lokal utvikling/demo med VARD_DEV_AUTH=1.
// Bytt ut med ekte sesjoner/JWT før produksjon.
export const authenticate: Authenticate = (request) => {
  if (process.env.VARD_DEV_AUTH === "1") {
    const header = request.headers["vard-dev-actor"];
    if (header !== undefined) {
      try {
        return JSON.parse(header);
      } catch {
        throw new Problem(401, "Unauthorized", "Vard-Dev-Actor is not JSON.");
      }
    }
  }
  return null;
};
