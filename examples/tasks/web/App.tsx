import { useMemo, useState } from "react";
import { createClient } from "../gen/client.ts";
import { App as Screens } from "../gen/ui/app.tsx";

// This file is yours. The screens are generated from vard-ui.json: change them there.
// Replace the development sign-in below with your own before anyone else can reach the service.
export function App() {
  const [actor, setActor] = useState(() => localStorage.getItem("vard-dev-actor") ?? "");
  const client = useMemo(
    () =>
      createClient({
        url: "/api",
        headers: (): Record<string, string> =>
          actor.trim() ? { "Vard-Dev-Actor": actor.trim() } : {},
      }),
    [actor],
  );
  const signIn = () => {
    const answer = window.prompt(
      'Vard-Dev-Actor (needs VARD_DEV_AUTH=1): {"client":"web","id":"<a User id>","role":"<a role>"}',
      actor,
    );
    if (answer === null) return;
    localStorage.setItem("vard-dev-actor", answer);
    setActor(answer);
  };
  return <Screens key={actor} client={client} onSignIn={signIn} />;
}
