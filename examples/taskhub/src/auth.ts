import type { Authenticate } from "../gen/app.ts";

// Who is calling? This file is yours: vard/1 leaves signing in to the application.
//
// Return the client, the id of the caller's User row and the role. Return null when the request
// has no credentials. Throw
// new Problem(401, "Unauthorized", "...") from "../gen/app.ts" when credentials are wrong.
export const authenticate: Authenticate = (request) => {
  // FOR DEVELOPMENT ONLY. With VARD_DEV_AUTH=1, a request says itself who it comes from:
  //   Vard-Dev-Actor: {"client":"web","id":"<a User id>","role":"<a role>"}
  // Replace this with sessions or tokens before anyone else can reach the service.
  if (process.env.VARD_DEV_AUTH === "1") {
    const header = request.headers["vard-dev-actor"];
    if (header !== undefined) return JSON.parse(header);
  }
  return null;
};
