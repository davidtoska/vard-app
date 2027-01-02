// What is around the fields of a form: where they stand, what belongs together, and what is wrong.
import { type FormEvent, type ReactNode, type RefObject, useEffect, useId, useRef } from "react";
import { Below, Heading, useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import { focusField } from "./frame.tsx";

export interface FormLayoutProps {
  /** What the form is called, above it. */
  title?: Text;
  /** Called when the user sends the form. The page is not loaded again. */
  onSubmit?(): void;
  /** It is being sent. */
  busy?: boolean;
  /** What is below the fields, such as the buttons. */
  actions?: ReactNode;
  /** As many columns as there is room for, up to this many. Without it, one. */
  columns?: 1 | 2 | 3;
  children: ReactNode;
}

/**
 * A form, with its fields under each other or in columns. The fields say themselves what is wrong,
 * so the browser does not check them: what is needed is for the page to see to, before it sends.
 */
export function FormLayout(props: FormLayoutProps) {
  const { title, onSubmit, busy, actions, columns = 1 } = props;
  const { t } = useBase();
  const id = useId();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) onSubmit?.();
  };
  return (
    <form
      className="vui-form vui-form-layout"
      noValidate
      onSubmit={submit}
      aria-busy={busy || undefined}
      aria-labelledby={title === undefined ? undefined : id}
    >
      {title !== undefined && <Heading id={id}>{t(title)}</Heading>}
      <Below titled={title !== undefined}>
        <div className={`vui-form-fields vui-columns-${columns}`}>{props.children}</div>
      </Below>
      {actions && <div className="vui-actions">{actions}</div>}
    </form>
  );
}

export interface FieldGroupProps {
  title: Text;
  help?: Text;
  /** None of the fields can be used. */
  disabled?: boolean;
  /** They stand beside each other when there is room, such as a postal code and its place. */
  beside?: boolean;
  children: ReactNode;
}

/** Fields that belong together, with the name of what they are. It is read out with each of them. */
export function FieldGroup({ title, help, disabled, beside, children }: FieldGroupProps) {
  const { t } = useBase();
  const id = useId();
  return (
    <fieldset
      className="vui-field-group"
      disabled={disabled}
      aria-describedby={help === undefined ? undefined : id}
    >
      <legend>{t(title)}</legend>
      {help !== undefined && (
        <p id={id} className="vui-muted">
          {t(help)}
        </p>
      )}
      <div className={beside ? "vui-form-fields vui-beside" : "vui-form-fields"}>{children}</div>
    </fieldset>
  );
}

/** What is wrong with one field. */
export interface FieldError {
  /** The `id` of the field. */
  id: string;
  label?: Text;
  text: Text;
}

export interface ErrorSummaryProps {
  /** In the order of the fields. Without any, nothing is shown. */
  errors: readonly FieldError[];
  title?: Text;
  /**
   * How many times the user has tried to send the form. With each new one the keyboard is moved
   * here, so that what is wrong is read out.
   */
  attempt?: number;
}

/** All that is wrong with a form, above it, each with a link to its field. */
export function ErrorSummary({ errors, title, attempt }: ErrorSummaryProps) {
  const { words } = useBase();
  const box = useRef<HTMLDivElement>(null);
  const some = errors.length > 0;
  const last = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!some) return;
    const again = last.current !== attempt;
    last.current = attempt;
    // Something became wrong while the user writes: they are not taken away from the field.
    if (!again && document.activeElement?.matches?.("input, select, textarea")) return;
    box.current?.focus();
  }, [some, attempt]);
  if (!some) return null;
  return <WrongFields box={box} errors={errors} title={title ?? words.fixFields} />;
}

/** The list itself. In a generated form the keyboard is at the first of the fields instead. */
export function WrongFields(props: {
  box?: RefObject<HTMLDivElement | null>;
  errors: readonly FieldError[];
  title: Text;
}) {
  const { t } = useBase();
  const id = useId();
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for fields, and this is about them.
    <div
      ref={props.box}
      className="vui-error vui-summary"
      role="group"
      tabIndex={-1}
      aria-labelledby={id}
    >
      <strong id={id}>{t(props.title)}</strong>
      <ul>
        {props.errors.map((error, index) => (
          <li key={`${index} ${error.id}`}>
            <a
              href={`#${error.id}`}
              onClick={(event) => {
                // The address says which screen it is, and is left alone.
                event.preventDefault();
                focusField(error.id);
              }}
            >
              {error.label === undefined ? t(error.text) : `${t(error.label)}: ${t(error.text)}`}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
