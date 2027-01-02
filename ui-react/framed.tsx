// The frame of a field that an app writes itself: the same props for every one of them.
import { type ReactNode, useId } from "react";
import { useBase } from "./base.tsx";
import type { NumberInput } from "./controls.tsx";
import type { Text } from "./core.ts";
import { FieldFrame, type FieldNames } from "./frame.tsx";

/** What every field takes. */
export interface AnyField {
  label: Text;
  help?: Text;
  /** What is wrong with the value, such as what the service said. Several are a list. */
  error?: Text | readonly Text[] | null;
  /** A value is needed. The field is marked, and says so: that it is there is for the form to check. */
  required?: boolean;
  disabled?: boolean;
  /** It can be read and copied, and not changed. */
  readOnly?: boolean;
  /** The id of the field, for an `ErrorSummary` that leads to it. */
  id?: string;
  /** The label is only for a screen reader: what the field is can be seen from where it stands. */
  labelHidden?: boolean;
}

/** The frame of a field written by hand, with the errors it found itself before the ones it got. */
export function Framed(
  props: AnyField & {
    several?: boolean;
    beside?: boolean;
    counted?: { n: number; total: number } | null;
    own?: string | null;
    onLeave?(): void;
    children(names: FieldNames & { shared: SharedProps }): ReactNode;
  },
) {
  const { t } = useBase();
  const made = useId();
  const { error, own, required, disabled, readOnly } = props;
  const given =
    error === undefined || error === null || error === ""
      ? []
      : Array.isArray(error)
        ? (error as readonly Text[])
        : [error as Text];
  return (
    <FieldFrame
      id={props.id ?? made}
      label={t(props.label)}
      help={props.help === undefined ? undefined : t(props.help)}
      errors={own ? [own] : given.map(t)}
      counted={props.counted}
      needed={required}
      several={props.several}
      beside={props.beside}
      labelHidden={props.labelHidden}
      announce
      onLeave={props.onLeave}
    >
      {(names) =>
        props.children({
          ...names,
          shared: {
            id: names.id,
            disabled,
            readOnly,
            "aria-describedby": names.describedBy,
            "aria-invalid": names.invalid || undefined,
            "aria-required": required || undefined,
          },
        })
      }
    </FieldFrame>
  );
}

export type SharedProps = Parameters<typeof NumberInput>[0]["shared"] & { id: string };
