// The interface in interface.vard-ui.ts, as vard-gen wrote it to gen/ui. Open /ui.html.
import { StrictMode, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { createClient } from "../gen/client.ts";
import { App } from "../gen/ui/app.tsx";

const ACTOR = "vetclinic.dev-actor";

function Root() {
  // With VARD_DEV_AUTH=1 the service reads who is calling from this header.
  const [actor, setActor] = useState(() => sessionStorage.getItem(ACTOR) ?? "");
  const client = useMemo(
    () =>
      createClient({
        url: "/api",
        headers: (): Record<string, string> =>
          actor.trim() ? { "Vard-Dev-Actor": actor.trim() } : {},
      }),
    [actor],
  );
  const change = (value: string) => {
    sessionStorage.setItem(ACTOR, value);
    setActor(value);
  };
  return (
    <>
      <label>
        Dev actor (JSON){" "}
        <input size={80} value={actor} onChange={(event) => change(event.target.value)} />
      </label>
      <App client={client} />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
