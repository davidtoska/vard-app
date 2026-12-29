// Runs in a worker thread: Node caches imported modules per thread, so only a new
// thread sees the spec file as it is now. A spec that never returns can be stopped.
import { parentPort, workerData } from "node:worker_threads";
import { runBuild } from "@srv/cli";

const { specPath, outPath } = workerData as { specPath: string; outPath: string };
const { result } = await runBuild(specPath, outPath);
parentPort?.postMessage(result);
