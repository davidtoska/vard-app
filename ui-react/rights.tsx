// How the screens follow what the service answers about the caller. A component asks here whether
// it is shown, and gets the answer of the service. No component has a rule of its own.
import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import { OneThing } from "./base.tsx";
import { useUi } from "./context.tsx";
import {
  blocked,
  type Check,
  type Clock,
  type Go,
  type ServiceMeta,
  type Uses,
  under,
  usesClosed,
} from "./core.ts";
import { Failure } from "./inputs.tsx";
import type { Right } from "./rights.ts";

// --- Commands -----------------------------------------------------------------------------------

/**
 * The part of the screen that says it when a check could not be read, so that it is said once and
 * not at every button. A list and a detail are such a part, for what belongs to their rows.
 */
export const CheckScope = createContext<string | null>(null);

/** The same for a question asked with `useCan`, which has no place of its own. */
const ScreenScope = createContext<string | null>(null);

/** A command and what is known of its inputs. */
export interface Wanted {
  command: string;
  values?: Record<string, unknown>;
}

export interface CommandRight {
  right: Right;
  /**
   * Whether the button is there. It is when the answer is yes, and it stays while the service is
   * asked about the row as it is now, so that the keyboard is not lost. It cannot be used then.
   */
  shown: boolean;
  /** A value it needs is missing, or may not be read by the caller: the service was not asked. */
  missing: boolean;
}

/**
 * What the service answers about some commands. One without values is in the lists. One with values
 * is checked, except when a value is missing: then the rule for missing values is the one to tell
 * the user about it.
 */
export function useCommandRights(wanted: readonly Wanted[], scope: string): CommandRight[] {
  const { rights, meta } = useUi();
  const missing = wanted.map(({ command, values }) =>
    blocked(under(meta.commands, command)?.input ?? {}, values),
  );
  const checks = wanted.map(({ command, values }, index): Check => {
    const known = values && Object.keys(values).length > 0 && !missing[index];
    return known ? { command, input: values } : { command };
  });
  const asked = JSON.stringify(checks.filter((check) => check.input));
  useEffect(() => rights.use(JSON.parse(asked) as Check[], scope), [rights, asked, scope]);
  const get = () => checks.map((check) => rights.check(check)).join(" ");
  const answers = useSyncExternalStore(rights.subscribe, get, get).split(" ") as Right[];
  // What was shown before this question, by the same caller.
  const before = useRef<{ rights: unknown; shown: readonly string[] }>({ rights, shown: [] });
  const had = before.current.rights === rights ? before.current.shown : [];
  const name = (index: number) => `${index} ${wanted[index]!.command}`;
  const found = wanted.map((_, index): CommandRight => {
    const right = answers[index]!;
    const stays = right === "waiting" && had.includes(name(index));
    return { right, shown: right === "yes" || stays, missing: missing[index]! };
  });
  useEffect(() => {
    const shown = found.flatMap((one, index) => (one.shown ? [name(index)] : []));
    before.current = { rights, shown };
  });
  return found;
}

/** The answer about one command, and the error when its own place must say it. */
export function useCommandRight(wanted: Wanted): CommandRight & { error: unknown; again(): void } {
  const { rights } = useUi();
  const own = useId();
  const around = useContext(CheckScope);
  const [found] = useCommandRights([wanted], around ?? own);
  return {
    ...found!,
    error: around === null && found!.right === "failed" ? rightsError(rights, own) : null,
    again: () => rights.again(),
  };
}

/** Why an answer is not there. The lists that could not be read are the reason for everything. */
const rightsError = (rights: ReturnType<typeof useUi>["rights"], scope: string) =>
  rights.failureIn(scope) ?? rights.error ?? new Error("failed");

/** That it could not be read what the user can do here, with a way to try again. */
export function RightsFailure({ error }: { error: unknown }) {
  const { rights, words } = useUi();
  return <Failure error={error} onRetry={() => rights.again()} about={words.rightsFailed} />;
}

/** Says once, for a part of the screen, that the answers for it could not be read. */
export function ChecksFailed({ scope }: { scope: string }) {
  const { rights } = useUi();
  const get = () => rights.failureIn(scope);
  const error = useSyncExternalStore(rights.subscribe, get, get);
  return error === null ? null : <RightsFailure error={error} />;
}

/** What a screen has around it: a place for what its own questions could not find out. */
export function ScreenChecks({ children }: { children: ReactNode }) {
  const scope = useId();
  return (
    <ScreenScope.Provider value={scope}>
      <ChecksFailed scope={scope} />
      <OneThing>{children}</OneThing>
    </ScreenScope.Provider>
  );
}

// --- For a screen written by hand ---------------------------------------------------------------

/** What the service has answered about who is signed in. */
export interface CallerNow {
  /**
   * "none" when the client has no `caller`: nothing is known, and the service is asked by using
   * it. "waiting" and "failed" are before there is an answer.
   */
  state: "none" | "waiting" | "failed" | "known";
  /** Who is signed in, or `null` when nobody is, or nobody has said. */
  id: string | null;
  views: readonly string[];
  commands: readonly string[];
  choice_sets: readonly string[];
  error: unknown;
  /** Asks again. */
  retry(): void;
}

/**
 * What the service answers about the caller. It is the names of what they can use, and no role: a
 * screen that reads a role has a rule of its own, and the service does not know of it.
 */
export function useCaller(): CallerNow {
  const { rights } = useUi();
  const { state, answer, error } = rights;
  return {
    state: answer || state === "yes" || state === "no" ? "known" : state,
    id: answer?.actor.id ?? null,
    views: answer?.views ?? [],
    commands: answer?.commands ?? [],
    choice_sets: answer?.choice_sets ?? [],
    error,
    retry: () => rights.again(),
  };
}

/**
 * Whether the service says that the caller can run a command, with the inputs that are known:
 * `useCan("task.close", { task_id })`. It is `false` until the answer is there. It is the answer of
 * the service and no promise: a command is checked in full when it is sent, whatever was answered.
 */
export function useCan(command: string, input?: Record<string, unknown>): boolean {
  const own = useId();
  const scope = useContext(ScreenScope);
  const [found] = useCommandRights([{ command, values: input }], scope ?? own);
  return found!.right === "yes" && !found!.missing;
}

export interface CanProps {
  command: string;
  /** The inputs that are known. Leave out what the user is to fill in. */
  input?: Record<string, unknown>;
  children: ReactNode;
  /** What is shown when the answer is no. */
  otherwise?: ReactNode;
}

/**
 * Shows what is in it when the service says that the caller can run the command. The error is
 * shown here when the answer could not be read.
 */
export function Can({ command, input, children, otherwise = null }: CanProps) {
  const { right, shown, missing, error } = useCommandRight({ command, values: input });
  if (error !== null) return <RightsFailure error={error} />;
  if (shown && !missing) return <>{children}</>;
  return right === "no" || missing ? otherwise : null;
}

/** The names of what a screen can know about the caller and the day. */
export type Known = "actor.id" | "request.today";

/**
 * Who is signed in, and which day it is: `known("actor.id")` and `known("request.today")`. Both
 * come from the service. The day is the one in the time zone of the service, by its clock, and
 * never the day of the user's machine. It is `null` when it is not known. A screen that is open
 * past midnight keeps the day it was opened on, which is the one the user sees.
 */
export function useKnown(): (name: Known) => string | null {
  const { rights, meta } = useUi();
  const day = useRef<{ rights: unknown; today: string | null } | null>(null);
  return (name) => {
    if (name === "actor.id") return rights.answer?.actor.id ?? null;
    if (name !== "request.today") throw new Error(`There is no value called "${name}".`);
    if (day.current?.rights !== rights || day.current.today === null) {
      day.current = { rights, today: rights.today(meta.service?.time_zone) };
    }
    return day.current.today;
  };
}

/**
 * The clock of the service, for a default that is the day or the time of the request. It is read
 * once, so that what the user sees is what is sent. `again` is for a form that starts anew.
 */
export function useClock(): { clock: Clock; again(): void } {
  const { rights, meta } = useUi();
  const held = useRef<{ rights: unknown; clock: Clock } | null>(null);
  if (held.current?.rights !== rights || held.current.clock.today === null) {
    held.current = { rights, clock: clockOf(rights, meta) };
  }
  const again = () => {
    held.current = null;
  };
  return { clock: held.current.clock, again };
}
const clockOf = (rights: ReturnType<typeof useUi>["rights"], meta: ServiceMeta): Clock => ({
  today: rights.today(meta.service?.time_zone),
  now: rights.now(),
});

// --- What a part of a screen has in it ----------------------------------------------------------

/** One thing in a screen or a group, as far as the answer of the service decides about it. */
export type Part =
  | { kind: "text" }
  | { kind: "views" | "choice_sets"; name: string }
  | { kind: "command"; command: string; values?: Record<string, unknown> }
  | { kind: "way"; to: Go }
  /** A group that is closed by what it says it uses. */
  | { kind: "closed" }
  /** A component written by hand: nothing is known of it, and it is shown. */
  | { kind: "other" };

/** The components of vard-ui/1 that say what they are. Each one puts itself here. */
const KINDS = new Map<unknown, (props: any) => Part>();
/** The components that only hold others. */
const HOLDERS = new Set<unknown>([Fragment]);

/** Marked as pure where it is used, so that a component an app does not use is not in its build. */
export const isPart = <P, C extends (props: P) => ReactNode>(
  component: C & ((props: P) => ReactNode),
  part: (props: P) => Part,
): C => {
  KINDS.set(component, part);
  return component;
};
export const holdsParts = <C,>(component: C): C => {
  HOLDERS.add(component);
  return component;
};

/** What an element is, when it is one of the components here. */
export const partOf = (element: ReactNode): Part | null =>
  (isValidElement(element) && KINDS.get(element.type)?.(element.props)) || null;

/** Everything in some children, also what is inside groups, tabs and fragments. */
function partsIn(children: ReactNode, closes: (uses: Uses) => boolean): Part[] {
  return Children.toArray(children).flatMap((child): Part[] => {
    if (!isValidElement(child)) return [{ kind: "text" }];
    if (HOLDERS.has(child.type)) {
      const held = child as ReactElement<{ children?: ReactNode; uses?: Uses }>;
      if (held.props.uses && closes(held.props.uses)) return [{ kind: "closed" }];
      return partsIn(held.props.children, closes);
    }
    return [partOf(child) ?? { kind: "other" }];
  });
}

/**
 * Which of these hold something the caller can use. "empty" is one that held something else than
 * texts, and all of it is closed. "closed" is one that is closed by what it says it uses.
 * "waiting" is one that nothing is known of yet.
 */
export function useHolds(
  groups: readonly { children: ReactNode; uses?: Uses }[],
): ("shown" | "waiting" | "empty" | "closed")[] {
  const { rights, open, leads } = useUi();
  const own = useId();
  const closes = (uses: Uses | undefined) =>
    rights.answer !== null && open !== null && usesClosed(uses, rights.answer, open);
  const all = groups.map(({ children }) => partsIn(children, closes));
  const commands = all.flat().filter((part) => part.kind === "command");
  const found = useCommandRights(commands, own);
  return all.map((parts, index) => {
    if (closes(groups[index]!.uses)) return "closed";
    const states = parts.flatMap((part): Right[] => {
      if (part.kind === "text") return [];
      if (part.kind === "other") return ["yes"];
      if (part.kind === "closed") return ["no"];
      if (part.kind === "way") return [leads(part.to) ? "yes" : "no"];
      if (part.kind === "command") {
        const { right, shown } = found[commands.indexOf(part)]!;
        return [shown ? "yes" : right];
      }
      return [rights.has(part.kind, part.name)];
    });
    if (states.length === 0 || states.some((state) => state === "yes" || state === "failed")) {
      return "shown";
    }
    return states.includes("waiting") ? "waiting" : "empty";
  });
}

/** Shows a component when what it shows is in the lists of the answer. */
export function Listed(props: {
  list: "views" | "choice_sets";
  name: string;
  /** What is shown while nobody knows. */
  waiting: ReactNode;
  children: ReactNode;
}) {
  const { rights } = useUi();
  const right = rights.has(props.list, props.name);
  if (right === "yes") return <>{props.children}</>;
  if (right === "waiting") return <>{props.waiting}</>;
  return right === "failed" ? <RightsFailure error={rights.error} /> : null;
}

// --- The keyboard -------------------------------------------------------------------------------

/**
 * A button goes away when the answer is another one, such as after its own command. When the
 * keyboard was at it, it goes to the row, or to the screen, and is not lost. `there` is whether the
 * button is shown.
 */
export function useKeepsKeyboard(of: RefObject<HTMLElement | null>, there: boolean) {
  // It is looked at before the page is changed: after that, the keyboard is nowhere.
  const element = of.current;
  const had = !there && element !== null && document.activeElement === element;
  const row = had ? element.closest<HTMLElement>("tr") : null;
  useLayoutEffect(() => {
    if (!had) return;
    const now = document.activeElement;
    if (now !== null && now !== document.body) return;
    const place = row && document.contains(row) ? row : document.querySelector(".vui-main");
    (place as HTMLElement | null)?.focus({ preventScroll: true });
  }, [had, row]);
}

/** Whether what is around is closed: its texts are then about nothing. */
export const Closing = createContext(false);

export function InClosed({ value, children }: { value: boolean; children: ReactNode }) {
  const around = useContext(Closing);
  return <Closing.Provider value={value || around}>{children}</Closing.Provider>;
}
