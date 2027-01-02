// Where something is on its way from the first step to the last, and a form in parts.
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Below, Drawing, Heading, useBase } from "./base.tsx";
import { Button } from "./basic.tsx";
import { fill, type Text } from "./core.ts";
import { ErrorSummary, type FieldError } from "./form.tsx";
import { ICONS } from "./icons.ts";

export interface Step {
  label: Text;
  /** More about it, such as when it was done. */
  note?: Text;
}

export interface StepsProps {
  /** What the steps are of. Without it, "Steps". */
  label?: Text;
  steps: readonly Step[];
  /** The step it is at, from 0. As many as there are steps, when all of them are done. */
  current: number;
  /** It has stopped at the step it is at, such as an application that was turned down. */
  failed?: boolean;
  /** Makes the steps before this one into buttons that lead back to them. */
  onStep?(index: number): void;
}

/** How far something has come. Each step says its state in words too, for who cannot see it. */
export function Steps({ label, steps, current, failed, onStep }: StepsProps) {
  const { t, words } = useBase();
  return (
    <ol className="vui-steps" aria-label={label === undefined ? words.steps : t(label)}>
      {steps.map((step, index) => {
        const done = index < current;
        const here = index === current;
        const state = done ? "done" : here ? (failed ? "failed" : "now") : "later";
        const said = {
          done: words.stepDone,
          now: words.stepNow,
          failed: words.stepFailed,
          later: words.stepLater,
        }[state];
        const inside = (
          <>
            <span className="vui-step-mark" aria-hidden="true">
              {done ? (
                <Drawing path={ICONS.check} />
              ) : state === "failed" ? (
                <Drawing path={ICONS.close} />
              ) : (
                index + 1
              )}
            </span>
            <span>
              {t(step.label)}
              <span className="vui-hidden">{`, ${said}`}</span>
            </span>
          </>
        );
        return (
          <li
            key={`${index} ${t(step.label)}`}
            data-state={state}
            aria-current={here ? "step" : undefined}
          >
            {done && onStep ? (
              <button type="button" className="vui-step" onClick={() => onStep(index)}>
                {inside}
              </button>
            ) : (
              <span className="vui-step">{inside}</span>
            )}
            {step.note !== undefined && <span className="vui-step-note">{t(step.note)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export interface FormPart extends Step {
  /**
   * What is wrong with what is filled in here, each with the `id` of its field. The next part is
   * only shown when there is nothing.
   */
  check?(): readonly FieldError[];
  /** The fields. What is filled in is kept by the page, and not here. */
  content: ReactNode;
}

export interface FormStepsProps {
  title?: Text;
  parts: readonly FormPart[];
  /** Everything is right, and the user sends it. This is the one place to run the command from. */
  onSubmit(): void;
  /** It is being sent. */
  busy?: boolean;
  /** What the last button says. Without it, "Save". */
  submitLabel?: Text;
  /** What is shown above the buttons, such as why it was not sent. */
  children?: ReactNode;
}

/**
 * A form in parts. Each part is checked before the next one is shown, and nothing is sent before
 * the last: everything goes with one command, so a case is never half made. A part that has been
 * shown stays as it is while the user goes back and forth.
 */
export function FormSteps(props: FormStepsProps) {
  const { title, parts, onSubmit, busy, submitLabel, children } = props;
  const { t, words } = useBase();
  const id = useId();
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState(0);
  // What was wrong when the user last tried to go on, and how many times they have tried.
  const [attempt, setAttempt] = useState(0);
  const [tried, setTried] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const current = Math.min(at, parts.length - 1);
  const last = current === parts.length - 1;
  const errors = tried ? (parts[current]?.check?.() ?? []) : [];
  // Another part is another page to who listens: it is read from its title.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    head.current?.focus();
  }, [current]);
  const go = (to: number) => {
    moved.current = to !== current;
    setTried(false);
    setAt(to);
    setSeen((most) => Math.max(most, to));
  };
  const stopAt = (index: number) => {
    if (index !== current) setAt(index);
    setTried(true);
    setAttempt((n) => n + 1);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!last) {
      if (parts[current]!.check?.().length) stopAt(current);
      else go(current + 1);
      return;
    }
    // All of it once more: a part before this one may depend on what was written later.
    const wrong = parts.findIndex((part) => (part.check?.() ?? []).length > 0);
    if (wrong >= 0) stopAt(wrong);
    else onSubmit();
  };
  return (
    <form
      className="vui-form vui-form-layout"
      noValidate
      onSubmit={submit}
      aria-busy={busy || undefined}
      aria-labelledby={title === undefined ? undefined : `${id}-title`}
    >
      {title !== undefined && <Heading id={`${id}-title`}>{t(title)}</Heading>}
      <Steps label={title} steps={parts} current={current} onStep={busy ? undefined : go} />
      <Below titled={title !== undefined}>
        <div ref={head} tabIndex={-1} className="vui-part-head">
          <Heading>{t(parts[current]!.label)}</Heading>
          <span className="vui-muted">
            {fill(words.stepOf, { n: current + 1, total: parts.length })}
          </span>
        </div>
        <ErrorSummary errors={errors} attempt={attempt} />
        {parts.map((part, index) =>
          index <= seen ? (
            <div key={index} className="vui-form-fields" hidden={index !== current}>
              {part.content}
            </div>
          ) : null,
        )}
      </Below>
      {children}
      <div className="vui-actions">
        {current > 0 && (
          <Button label={words.before} disabled={busy} onClick={() => go(current - 1)} />
        )}
        <Button
          type="submit"
          emphasis="primary"
          busy={busy}
          label={last ? (submitLabel ?? words.submit) : words.next}
        />
      </div>
    </form>
  );
}
