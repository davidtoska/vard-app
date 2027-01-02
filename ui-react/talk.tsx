// What has happened with a case, and what people have said about it.
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Avatar } from "./avatar.tsx";
import { Icon, type Tone, ToneDrawing, useBase } from "./base.tsx";
import { Button, Skeleton } from "./basic.tsx";
import { formatValue, type Text } from "./core.ts";
import { TextArea } from "./fields.tsx";
import type { IconName } from "./icons.ts";
import { Failure } from "./inputs.tsx";
import { useGuard } from "./leave.tsx";

/** A day such as "2027-01-15", or a moment such as "2027-01-15T09:30:00Z". */
function When({ at }: { at: string }) {
  const base = useBase();
  const type = /^\d{4}-\d\d-\d\d$/.test(at) ? "date" : "timestamp";
  const text = formatValue(at, { type }, { ...base, enumLabel: () => undefined });
  return <time dateTime={at}>{text}</time>;
}

export interface TimelineEvent {
  key: string;
  /** When: a day, or a moment. */
  at: string;
  /** What happened. */
  what: Text;
  /** Who did it, as the user reads it. */
  who?: Text;
  icon?: IconName;
  tone?: Tone;
  /** More about it, such as what was changed. */
  children?: ReactNode;
}

export interface TimelineProps {
  label: Text;
  /** In the order they are shown. `null` while they are on their way. */
  events: readonly TimelineEvent[] | null;
  empty?: Text;
}

/** What has happened, one line for each. The application says what it was: nothing is made up here. */
export function Timeline({ label, events, empty }: TimelineProps) {
  const { t, words } = useBase();
  if (events === null) return <Skeleton />;
  if (events.length === 0) {
    return <p className="vui-empty">{empty === undefined ? words.noEvents : t(empty)}</p>;
  }
  return (
    <ol className="vui-timeline" aria-label={t(label)}>
      {events.map((event) => (
        <li key={event.key} className={event.tone && `vui-is-${event.tone}`}>
          <span className="vui-timeline-mark" aria-hidden="true">
            {event.icon || !event.tone ? (
              <Icon name={event.icon} />
            ) : (
              <ToneDrawing tone={event.tone} />
            )}
          </span>
          <div className="vui-timeline-body">
            {/* An icon of its own has taken the place of the one that says the tone. */}
            {event.tone && event.icon && (
              <span className="vui-timeline-tone" aria-hidden="true">
                <ToneDrawing tone={event.tone} />
              </span>
            )}
            {event.tone && event.tone !== "information" && (
              <span className="vui-hidden">{`${words[event.tone]}: `}</span>
            )}
            <span>{t(event.what)}</span>
            <span className="vui-muted vui-by">
              {event.who !== undefined && <>{t(event.who)}, </>}
              <When at={event.at} />
            </span>
            {event.children}
          </div>
        </li>
      ))}
    </ol>
  );
}

export interface Comment {
  key: string;
  who: string;
  at: string;
  /** What they wrote, as plain text. An address in it is not a link. */
  text: string;
  /** The address of a picture of them. See `Avatar`. */
  picture?: string;
}

export interface CommentListProps {
  label: Text;
  /** In the order they are shown. `null` while they are on their way. */
  comments: readonly Comment[] | null;
  /**
   * Sends what the user wrote. The field is emptied when it has gone well, and keeps the text when
   * the promise fails. Without it, there is no field to write in.
   */
  onSend?(text: string): Promise<unknown>;
  maxLength?: number;
  empty?: Text;
}

/** What people have said, and a field to say something in. */
export function CommentList(props: CommentListProps) {
  const { label, comments, onSend, maxLength, empty } = props;
  const { t, words } = useBase();
  return (
    <section className="vui-comments" aria-label={t(label)}>
      {comments === null && <Skeleton />}
      {comments?.length === 0 && (
        <p className="vui-empty">{empty === undefined ? words.noComments : t(empty)}</p>
      )}
      {comments !== null && comments.length > 0 && (
        <ol>
          {comments.map((comment) => (
            <li key={comment.key}>
              <Avatar name={comment.who} picture={comment.picture} quiet />
              <div>
                <strong>{comment.who}</strong>{" "}
                <span className="vui-muted">
                  <When at={comment.at} />
                </span>
                <p>{comment.text}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {onSend && <Write onSend={onSend} maxLength={maxLength} />}
    </section>
  );
}

function Write({
  onSend,
  maxLength,
}: Required<Pick<CommentListProps, "onSend">> & { maxLength?: number }) {
  const { words } = useBase();
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const sending = useRef(false);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const some = text.trim() !== "";
  const now = useRef(some);
  now.current = some;
  useGuard(some, () => now.current);
  const send = async () => {
    // Nothing is sent twice, also when the key is pressed again before the page is drawn.
    if (sending.current || !now.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSend(text);
      if (shown.current) setText("");
    } catch (failure) {
      if (shown.current) setError(failure ?? new Error("failed"));
    } finally {
      sending.current = false;
      if (shown.current) setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void send();
      }}
    >
      <TextArea
        id={id}
        label={words.writeComment}
        value={text}
        onChange={setText}
        maxLength={maxLength}
        rows={2}
        readOnly={busy}
      />
      {error !== null && <Failure error={error} size="small" />}
      <div className="vui-actions">
        <Button type="submit" label={words.send} busy={busy} disabled={!some && words.needed} />
      </div>
    </form>
  );
}
