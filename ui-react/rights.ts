// What the service answers about the caller, and the questions of a screen gathered into few
// requests. Nothing is decided here: an answer that is not there is not a yes.
import { type CallerAnswer, type Check, checkKey, dayIn, errorCode, splitChecks } from "./core.ts";

/**
 * What is known about something the service decides. With a client that cannot ask, it is always
 * "yes": the service refuses what it refuses, as it always does.
 */
export type Right = "yes" | "no" | "waiting" | "failed";

/** Asks the service about the caller, and about each check. */
type Ask = (checks?: Check[]) => Promise<CallerAnswer>;

interface Entry {
  check: Check;
  /** The last answer, or `null` before there is one. */
  answer: boolean | null;
  error: unknown;
  /** It must be asked in the next request. */
  wanted: boolean;
  /** The number of the request that may answer it. An older one comes too late. */
  run: number;
  /** Who uses it, and the part of the screen that says so when it cannot be read. */
  users: Map<object, string>;
}

/** What one caller can use. Another caller gets another one, and nothing of this. */
export class Rights {
  /** "none": the client cannot ask, and everything is as it was before there was an answer. */
  state: "none" | Right = "waiting";
  answer: CallerAnswer | null = null;
  error: unknown = null;
  private ask: Ask | undefined;
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private active = false;
  private planned = false;
  private listsWanted = true;
  private runs = 0;
  /** The newest request whose lists are used. */
  private listsFrom = 0;
  private clock = { service: Number.NaN, here: 0 };

  constructor(ask: Ask | undefined) {
    this.ask = ask;
    if (!ask) this.state = "none";
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private tell() {
    for (const listener of [...this.listeners]) listener();
  }

  /** What changes what the screens are: the state, the caller and the lists. */
  lists = (): string => {
    const { answer } = this;
    if (!answer) return this.state;
    return JSON.stringify([answer.actor.id, answer.views, answer.commands, answer.choice_sets]);
  };

  /** Begins to ask. React starts it twice while developing: the first time has asked nothing. */
  start(): void {
    this.active = true;
    this.plan();
  }
  stop(): void {
    this.active = false;
    this.runs++;
    for (const entry of this.entries.values()) {
      entry.run = this.runs;
      entry.wanted = true;
    }
    this.listsFrom = this.runs;
    this.listsWanted = true;
  }

  /** Whether a view or a choice set is in the answer. */
  has(list: "views" | "choice_sets" | "commands", name: string): Right {
    if (this.state === "none") return "yes";
    if (!this.answer) return this.state;
    return this.answer[list].includes(name) ? "yes" : "no";
  }

  /** What was answered about a check. One that nobody has asked about waits. */
  check(check: Check): Right {
    const command = this.has("commands", check.command);
    if (command !== "yes" || this.state === "none" || check.input === undefined) return command;
    const entry = this.entries.get(checkKey(check));
    if (!entry) return "waiting";
    if (entry.error !== null) return "failed";
    if (entry.answer === null) return "waiting";
    return entry.answer ? "yes" : "no";
  }

  /** Why what a part of the screen asked about could not be read, or `null`. */
  failureIn(scope: string): unknown {
    for (const entry of this.entries.values()) {
      if (entry.error !== null && [...entry.users.values()].includes(scope)) return entry.error;
    }
    return null;
  }

  /** Something on the screen needs the answer to these, until what is returned is called. */
  use(checks: readonly Check[], scope: string): () => void {
    if (this.state === "none" || checks.length === 0) return () => {};
    const user = {};
    const keys = checks.map(checkKey);
    checks.forEach((check, index) => {
      const key = keys[index]!;
      let entry = this.entries.get(key);
      if (!entry) {
        entry = { check, answer: null, error: null, wanted: true, run: 0, users: new Map() };
        this.entries.set(key, entry);
      }
      entry.users.set(user, scope);
    });
    this.plan();
    return () => {
      for (const key of keys) this.entries.get(key)?.users.delete(user);
      this.plan();
    };
  }

  /**
   * Asks once more: everything, or what one part of the screen needs. What was answered holds
   * until the new answer is there. What failed waits.
   */
  again(scope?: string): void {
    if (this.state === "none") return;
    let waits = false;
    for (const entry of this.entries.values()) {
      if (scope !== undefined && ![...entry.users.values()].includes(scope)) continue;
      entry.wanted = true;
      waits ||= entry.error !== null;
      entry.error = null;
    }
    if (scope === undefined) this.listsWanted = true;
    if (this.state === "failed") {
      this.state = "waiting";
      this.error = null;
      waits = true;
    }
    if (waits) this.tell();
    this.plan();
  }

  /** What is asked for at the same moment goes in the same request. */
  private plan() {
    if (this.planned || !this.active || !this.ask) return;
    this.planned = true;
    queueMicrotask(() => {
      this.planned = false;
      if (this.active) this.send();
    });
  }

  private send() {
    const wanted: Entry[] = [];
    for (const [key, entry] of this.entries) {
      if (entry.users.size === 0) this.entries.delete(key);
      else if (entry.wanted) wanted.push(entry);
    }
    if (wanted.length === 0 && !this.listsWanted) return;
    this.listsWanted = false;
    const run = ++this.runs;
    for (const entry of wanted) {
      entry.wanted = false;
      entry.run = run;
    }
    const parts = splitChecks(wanted.map((entry) => entry.check));
    for (const part of parts.length ? parts : [[]]) void this.request(part, run);
  }

  private async request(checks: Check[], run: number) {
    const mine = checks.flatMap((check) => this.entries.get(checkKey(check)) ?? []);
    try {
      // With nothing to check, the body of the request is empty.
      const answer = await this.ask!(checks.length ? checks : undefined);
      if (!Array.isArray(answer?.checks ?? []) || (answer.checks ?? []).length !== checks.length) {
        throw new Error("The answer does not fit the checks.");
      }
      if (run >= this.listsFrom) {
        this.listsFrom = run;
        this.answer = answer;
        this.state = "yes";
        this.error = null;
        this.clock = { service: Date.parse(answer.now), here: performance.now() };
      }
      mine.forEach((entry, index) => {
        if (entry.run !== run) return;
        entry.answer = answer.checks[index] === true;
        entry.error = null;
      });
    } catch (failure) {
      const error = failure ?? new Error("failed");
      // What the lists said before still holds. Without them, there is nothing to show yet.
      if (run >= this.listsFrom && !this.answer) {
        this.state = "failed";
        this.error = error;
      }
      for (const entry of mine) {
        if (entry.run !== run) continue;
        entry.answer = null;
        entry.error = error;
      }
    }
    this.tell();
  }

  /** The day at the service, from its own clock and the time since it answered. */
  today(timeZone: string | undefined): string | null {
    const { service, here } = this.clock;
    return dayIn(service + performance.now() - here, timeZone);
  }

  /** The time at the service, by the same clock. */
  now(): string | null {
    const { service, here } = this.clock;
    const moment = service + performance.now() - here;
    return Number.isFinite(moment) ? new Date(moment).toISOString() : null;
  }

  /** After an answer that refuses, what the caller can use may be something else. */
  refused(error: unknown): void {
    if (errorCode(error) === "Forbidden") this.again();
  }
}
