import { type Authenticate, Problem } from "../gen/app.ts";

// Who is calling? This file is yours: vard/1 leaves signing in to the application.
//
// Return the client, the id of the caller's User row and the role. Return null when the request
// has no credentials: the caller is then anonymous where the spec allows it. Throw
// new Problem(401, "Unauthorized", "...") when credentials are wrong.
//
// The id must be the id of a stored User. The first User is not made by a command, since nobody
// may run one yet: insert it when the service is set up, for example in src/main.ts.
export const authenticate: Authenticate = (request) => {
  // FOR DEVELOPMENT ONLY. With VARD_DEV_AUTH=1, a request says itself who it comes from:
  //   Vard-Dev-Actor: {"client":"web","id":"<a User id>","role":"<a role>"}
  // Replace this with sessions or tokens before anyone else can reach the service.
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
