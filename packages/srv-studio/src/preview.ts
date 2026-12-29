import { Worker } from "node:worker_threads";
import { fingerprint } from "./files.js";
import { type Project, Refused } from "./project.js";
import { workerUrl } from "./tools.js";
import type { PreviewCall, PreviewMeta, PreviewResult } from "./types.js";

const TIMEOUT_MS = 30_000;

interface Running {
  worker: Worker;
  run: number;
  inputs: string;
  pending: Map<number, { resolve(value: unknown): void; reject(err: Error): void }>;
}

/** The app in a worker thread. Starts on first use and again when gen/ or src/ has changed. */
export class Preview {
  #project: Project;
  #current: Running | null = null;
  #runs = 0;
  #calls = 0;

  constructor(project: Project) {
    this.#project = project;
  }

  #ensure(): Running {
    const inputs = fingerprint(this.#project.dir, ["gen", "src"]);
    if (this.#current?.inputs === inputs) return this.#current;
    this.stop();
    const worker = new Worker(workerUrl("preview"), {
      workerData: {
        appDir: this.#project.dir,
        handlerFiles: [...new Set(this.#project.handlerExports().values())],
      },
      execArgv: ["--disable-warning=ExperimentalWarning"],
    });
    const running: Running = { worker, run: ++this.#runs, inputs, pending: new Map() };
    const lost = (reason: string) => {
      for (const p of running.pending.values()) p.reject(new Error(reason));
      running.pending.clear();
      if (this.#current === running) this.#current = null;
    };
    worker.on("message", (msg: { id: number; value?: unknown; error?: string }) => {
      const p = running.pending.get(msg.id);
      running.pending.delete(msg.id);
      if (msg.error !== undefined) p?.reject(new Refused(msg.error));
      else p?.resolve(msg.value);
    });
    worker.on("error", (err) => lost(err instanceof Error ? err.message : String(err)));
    worker.on("exit", () => lost("The preview stopped."));
    worker.unref();
    this.#current = running;
    return running;
  }

  async #ask<T>(call?: PreviewCall): Promise<{ run: number; value: T }> {
    const running = this.#ensure();
    const id = ++this.#calls;
    let timer: NodeJS.Timeout | undefined;
    try {
      const value = await new Promise<unknown>((resolve, reject) => {
        running.pending.set(id, { resolve, reject });
        timer = setTimeout(() => {
          reject(new Error(`The app did not answer in ${TIMEOUT_MS / 1000} seconds.`));
          void running.worker.terminate();
        }, TIMEOUT_MS);
        running.worker.postMessage({ id, call });
      });
      return { run: running.run, value: value as T };
    } finally {
      clearTimeout(timer);
    }
  }

  async meta(): Promise<PreviewMeta> {
    const { generation } = await this.#project.status();
    const { run, value } = await this.#ask<Omit<PreviewMeta, "run" | "out_of_date">>();
    return { run, out_of_date: generation.out_of_date.length > 0, ...value };
  }

  async call(req: PreviewCall): Promise<PreviewResult> {
    const { run, value } = await this.#ask<Omit<PreviewResult, "run">>(req);
    return { run, ...value };
  }

  /** The next call starts from the seed data again. */
  stop(): void {
    void this.#current?.worker.terminate();
    this.#current = null;
  }
}
