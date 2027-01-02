// What is done with the rows the user has chosen. The service has no command for many rows: the
// command is run once for each of them, and one that fails takes nothing back of the others.
import { useEffect, useId, useRef, useState } from "react";
import { button, type Emphasis, Icon, useBase } from "./base.tsx";
import { Progress } from "./basic.tsx";
import { useShown, useTheirs, useUi } from "./context.tsx";
import {
  blocked,
  blockedText,
  commandBody,
  errorCode,
  errorText,
  fieldErrorText,
  fill,
  formErrors,
  newKey,
  type Row,
  type Text,
  under,
} from "./core.ts";
import { useGuard } from "./leave.tsx";
import { ConfirmDialog } from "./overlay.tsx";

/** A command for each of the rows that are chosen. */
export interface BulkAction<R extends object = Row> {
  command: string;
  label: Text;
  icon?: string;
  /** What is sent for a row. */
  values: (row: R) => Record<string, unknown>;
  /** A text the user must agree to, once for all the rows. */
  confirm?: Text;
  emphasis?: Emphasis;
}

/** A row that can be chosen. */
export interface Chosen {
  key: string;
  name: string;
  row: Row;
}

interface Result {
  label: string;
  well: number;
  total: number;
  /** The ones that were not done, with why. The others were not tried. */
  failed: { key: string; name: string; why: string }[];
  untried: number;
}

/**
 * The bar above the rows: how many are chosen, and what can be done with them. It is there also
 * when none is, so that nothing on the page moves when the first one is chosen.
 */
export function ManyBar(props: {
  actions: readonly BulkAction<Row>[];
  /** The ones that are chosen, in the order of the rows. */
  chosen: readonly Chosen[];
  /** How many rows are shown. */
  shown: number;
  onChosen(keys: string[]): void;
  /** The rows are being done, so the choice stays as it is. */
  onBusy(busy: boolean): void;
}) {
  const { chosen, shown, onChosen } = props;
  const ui = useUi();
  const { words, t, notify } = useBase();
  const id = useId();
  const [run, setRun] = useTheirs<{ action: BulkAction<Row>; n: number; total: number } | null>(
    null,
  );
  const [result, setResult] = useTheirs<Result | null>(null);
  const [asking, setAsking] = useTheirs<BulkAction<Row> | null>(null);
  const [stopping, setStopping] = useState(false);
  const stop = useRef(false);
  const running = useRef(false);
  const there = useShown();
  const using = useRef(ui);
  using.current = ui;
  const pressed = useRef<HTMLButtonElement | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  // A request without an answer may have been done. It is sent again with the same key.
  const keys = useRef(new Map<string, string>());
  const latest = useRef({ onChosen });
  latest.current = { onChosen };
  useGuard(run !== null, () => running.current, words.leaveRun);
  const busy = run !== null;
  const { onBusy } = props;
  useEffect(() => {
    if (!busy) return;
    onBusy(true);
    return () => onBusy(false);
  }, [busy, onBusy]);

  const inputsOf = (command: string) => under(ui.meta.commands, command);

  /** Why a row was not done, as the user reads it. */
  const whyOf = (error: unknown, command: string): string => {
    const fields = formErrors(error, new Set());
    const input = inputsOf(command)?.input ?? {};
    return fields.length > 0
      ? fields.map((one) => fieldErrorText(one, under(input, one.field), ui)).join(" ")
      : errorText(error, words, undefined, ui.ownError);
  };

  const start = async (action: BulkAction<Row>) => {
    if (running.current || chosen.length === 0) return;
    running.current = true;
    stop.current = false;
    setStopping(false);
    setResult(null);
    const rows = [...chosen];
    const mine = ui.who;
    const meta = inputsOf(action.command);
    const keyed = meta?.idempotency === "optional" || meta?.idempotency === "required";
    const label = t(action.label);
    const failed: Result["failed"] = [];
    const done = new Set<string>();
    const old = new Set<string>();
    let all = false;
    let tried = 0;
    for (const { key, name, row } of rows) {
      // Another user has signed in, or this one has asked to stop, or has left.
      if (stop.current || using.current.who !== mine || !there.current) break;
      setRun({ action, n: tried, total: rows.length });
      tried++;
      const values = action.values(row);
      if (blocked(meta?.input ?? {}, values)) {
        failed.push({ key, name, why: blockedText(values, words) });
        continue;
      }
      const { body } = commandBody(meta?.input ?? {}, values);
      const same = `${action.command} ${JSON.stringify(body)}`;
      if (keyed && !keys.current.has(same)) keys.current.set(same, newKey());
      try {
        const answer = await using.current.client.command(action.command, body, {
          idempotencyKey: keys.current.get(same),
        });
        keys.current.delete(same);
        done.add(key);
        for (const view of answer.invalidates) old.add(view);
      } catch (failure) {
        const code = errorCode(failure);
        if (code !== null) keys.current.delete(same);
        if (code === "VersionConflict") all = true;
        failed.push({ key, name, why: whyOf(failure, action.command) });
        // Nobody is signed in any more: the rest would fail in the same way.
        if (code === "Unauthorized") break;
      }
    }
    running.current = false;
    if (using.current.who !== mine) return;
    const untried = rows.length - tried;
    setRun(null);
    setResult({ label, well: done.size, total: rows.length, failed, untried });
    latest.current.onChosen(rows.flatMap(({ key }) => (done.has(key) ? [] : [key])));
    if (tried > 0) ui.rights.again();
    if (all) ui.refresh();
    else if (old.size > 0) ui.refresh([...old]);
    // The user has left, and is told where they are by now.
    if (!there.current && done.size < rows.length) {
      const said = fill(words.wentWell, { n: done.size, total: rows.length });
      notify({ text: `${label}: ${said}`, tone: "warning" });
    }
  };
  const press = (action: BulkAction<Row>, element: HTMLButtonElement) => {
    if (busy || chosen.length === 0) return;
    pressed.current = element;
    if (action.confirm) setAsking(action);
    else void start(action);
  };

  const offered = props.actions.filter(
    ({ command }) => ui.rights.has("commands", command) === "yes",
  );
  const number = (n: number) => new Intl.NumberFormat(ui.language).format(n);
  const count =
    chosen.length === 0
      ? words.nothingChosen
      : fill(words.chosenOf, { n: number(chosen.length), total: number(shown) });
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for fields, and this is about rows.
    <div
      ref={bar}
      tabIndex={-1}
      className="vui-many-bar"
      role="group"
      aria-labelledby={`${id}-count`}
      data-chosen={chosen.length > 0 || undefined}
    >
      <div className="vui-many-head">
        <span id={`${id}-count`} role="status">
          {count}
        </span>
        <span className="vui-actions">
          {offered.map((action) => {
            const name = t(action.label);
            return (
              <button
                key={`${action.command} ${name}`}
                type="button"
                className={button(action.emphasis, true, name)}
                // A button that is disabled loses the keyboard.
                aria-disabled={busy || chosen.length === 0 || undefined}
                aria-busy={(run !== null && t(run.action.label) === name) || undefined}
                aria-describedby={`${id}-count${chosen.length > 0 ? ` ${id}-each` : ""}`}
                onClick={(event) => press(action, event.currentTarget)}
              >
                <Icon name={action.icon} />
                {name}
              </button>
            );
          })}
          {chosen.length > 0 && !busy && (
            <button
              type="button"
              className={button("normal", true)}
              onClick={(event) => {
                // The button goes away. The first one beside it has the keyboard then, and when it is
                // alone, the bar itself, which says that nothing is chosen.
                const before = event.currentTarget.parentElement?.querySelector("button");
                if (before !== event.currentTarget) before?.focus();
                else bar.current?.focus();
                setResult(null);
                onChosen([]);
              }}
            >
              {words.chooseNone}
            </button>
          )}
        </span>
      </div>
      {offered.length > 0 && chosen.length > 0 && (
        <p id={`${id}-each`} className="vui-muted">
          {words.oneByOne}
        </p>
      )}
      {run && (
        <div className="vui-many-run">
          <Progress
            label={run.action.label}
            value={run.n}
            max={run.total}
            text={fill(words.progress, { n: number(run.n), total: number(run.total) })}
          />
          <button
            type="button"
            className={button("normal", true)}
            aria-disabled={stopping || undefined}
            onClick={() => {
              stop.current = true;
              setStopping(true);
              // It goes away when the one that is on its way has an answer.
              pressed.current?.focus();
            }}
          >
            {words.stop}
          </button>
        </div>
      )}
      <div role="status">
        {result && (
          <p className={result.well === result.total ? "vui-well" : undefined}>
            {[
              `${result.label}: ${fill(words.wentWell, { n: number(result.well), total: number(result.total) })}`,
              result.untried > 0 ? fill(words.notTried, { n: number(result.untried) }) : "",
              result.well < result.total ? words.stillChosen : "",
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
      </div>
      {result && result.failed.length > 0 && (
        <ul className="vui-error">
          {result.failed.map(({ key, name, why }) => (
            <li key={key}>
              <strong>{name}</strong>: {why}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={asking !== null}
        title={asking?.label ?? ""}
        text={`${t(asking?.confirm ?? "")} ${count} ${words.oneByOne}`}
        confirmLabel={asking?.label}
        emphasis={asking?.emphasis}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          const action = asking;
          setAsking(null);
          if (action) void start(action);
        }}
      />
    </div>
  );
}
