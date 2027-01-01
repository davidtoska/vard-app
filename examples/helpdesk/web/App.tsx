import { useMemo, useState } from "react";
import { createClient } from "../gen/client.ts";
import { App as Screens } from "../gen/ui/app.tsx";

const KEY = "helpdesk-dev-actor";

// The screens are generated from interface.vard-ui.ts into gen/ui. This file only says who is
// calling, and that is for development: with VARD_DEV_AUTH=1 the server believes the header.
// Replace it together with src/auth.ts.
export function App() {
  const [actor, setActor] = useState(() => sessionStorage.getItem(KEY) ?? "");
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
    const next = window.prompt(
      'Who is calling? {"client":"web","id":"<a User id>","role":"admin"}',
      actor,
    );
    if (next === null) return;
    sessionStorage.setItem(KEY, next);
    setActor(next);
  };
  return <Screens client={client} onSignIn={signIn} />;
}
