import { createServer } from "node:http";
import { createApp, openDatabase } from "../gen/app.ts";
import { authenticate } from "./auth.ts";

const app = createApp({
  db: openDatabase(process.env.DATABASE ?? "data/taskhub.db"),
  authenticate,
  ports: {},
  // Events are stored with the changes. Send them on from here: throw to get one again.
  onEvent: (event) => console.log("event", event.name, event.payload),
});

const port = Number(process.env.PORT ?? 3000);
createServer(app.handle).listen(port, () => {
  console.log(`TaskHub is running at http://localhost:${port}`);
});
