// Several files, for a screen that an app writes itself: a field of the service holds one file, and
// a generated form has a field for it. Each file is sent on its own, and can be tried again.
import { type DragEvent, useEffect, useId, useRef, useState } from "react";
import { button, Icon, useBase } from "./base.tsx";
import { useService } from "./context.tsx";
import { FileChooser } from "./controls.tsx";
import {
  errorText,
  fileKinds,
  fileName,
  fileRefused,
  fill,
  formatBytes,
  type Text,
  type Uploaded,
  under,
} from "./core.ts";
import { type AnyField, Framed } from "./framed.tsx";

// --- The list -----------------------------------------------------------------------------------

/** One file, and how it goes with it. */
export interface FieldFile {
  key: string;
  name: string;
  size?: number;
  state: "waiting" | "sending" | "sent" | "failed";
  /** Why it was not sent. */
  error?: string;
  /** Whether it is of use to send it again. It is not when the file cannot be used here. */
  again?: boolean;
}

export interface FileListProps {
  /** What the list is of, for a screen reader. Without it, "Files". */
  label?: Text;
  files: readonly FieldFile[];
  onRemove?(file: FieldFile): void;
  onRetry?(file: FieldFile): void;
}

/**
 * Files, and how it goes with each. The service does not say how far a file has come, so neither
 * does the list: it only says that it is on its way.
 */
export function FileList({ label, files, onRemove, onRetry }: FileListProps) {
  const { t, words, language } = useBase();
  const list = useRef<HTMLUListElement>(null);
  // The keyboard goes to the next file when the one it was at is taken away.
  const next = useRef<number | null>(null);
  useEffect(() => {
    const at = next.current;
    next.current = null;
    if (at === null) return;
    const all = list.current?.querySelectorAll<HTMLElement>("[data-remove]") ?? [];
    all[Math.min(at, all.length - 1)]?.focus();
  }, [files.length]);
  if (files.length === 0) return null;
  const states = { waiting: words.waits, sending: words.sending, sent: words.sent };
  return (
    // biome-ignore lint/a11y/noRedundantRoles: a list without marks is not read as one by every browser.
    <ul ref={list} role="list" className="vui-files" aria-label={label ? t(label) : words.files}>
      {files.map((file, index) => (
        <li key={file.key} data-state={file.state}>
          <Icon name="file" />
          <span className="vui-file-name">
            <span>{file.name}</span>
            <span className="vui-muted" role="status">
              {[
                file.size === undefined ? "" : formatBytes(file.size, language),
                file.state === "failed" ? "" : states[file.state],
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {file.state === "failed" && (
              <span className="vui-field-error" role="alert">
                {`${words.notSent}: ${file.error ?? words.failed}`}
              </span>
            )}
          </span>
          {(onRemove || onRetry) && (
            <span className="vui-actions">
              {file.state === "failed" && file.again && onRetry && (
                <button
                  type="button"
                  className={button("normal", true)}
                  aria-label={`${words.tryAgain}: ${file.name}`}
                  onClick={(event) => {
                    // The button goes away. The one beside it has the keyboard then.
                    event.currentTarget.parentElement
                      ?.querySelector<HTMLElement>("[data-remove]")
                      ?.focus();
                    onRetry(file);
                  }}
                >
                  {words.tryAgain}
                </button>
              )}
              {onRemove && (
                <button
                  type="button"
                  data-remove=""
                  className={button("normal", true)}
                  aria-label={`${words.remove}: ${file.name}`}
                  onClick={() => {
                    next.current = index;
                    onRemove(file);
                  }}
                >
                  {words.remove}
                </button>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// --- The field ----------------------------------------------------------------------------------

/** A file that has been sent. `file` is what a command gets. */
export type SentFile = Uploaded & { size?: number };

export interface FileFieldProps extends AnyField {
  /** The files that have been sent, in the order they were chosen. */
  value: readonly SentFile[];
  /** Files may be sent at the same time, so it takes a function of what there is by then. */
  onChange(change: (files: readonly SentFile[]) => SentFile[]): void;
  /**
   * Where the files are sent: the command and its input that they are for, or a function of the
   * page's own. With a command, `accept` and `maxBytes` are the ones of the service.
   */
  send: { command: string; input: string } | ((file: File) => Promise<Uploaded>);
  /** The types, such as "application/pdf", "image/*" and ".csv". */
  accept?: readonly string[];
  maxBytes?: number;
  /** The most files. Without it, one. */
  max?: number;
  /** Some are on their way, or were not sent. The form waits. */
  onBusy?(busy: boolean): void;
}

interface Held extends FieldFile {
  file: File;
}

/**
 * Drop files, or choose them. The type and the size are checked before anything is sent, and the
 * files are sent one after the other.
 */
export function FileField(props: FileFieldProps) {
  const { value, onChange, send, max = 1, onBusy, ...frame } = props;
  const { accept: ownTypes, maxBytes: ownMost, ...around } = frame;
  const { words, language } = useBase();
  const service = useService();
  const made = useId();
  const input = useRef<HTMLInputElement>(null);
  const [held, setHeld] = useState<readonly Held[]>([]);
  const now = useRef(held);
  now.current = held;
  const [tooMany, setTooMany] = useState(false);
  const [over, setOver] = useState(false);
  const count = useRef(0);

  const ofService =
    typeof send === "function"
      ? undefined
      : under(under(service?.meta.commands, send.command)?.input, send.input);
  const accept = ownTypes ?? ofService?.file?.accept ?? [];
  const most = ownMost ?? ofService?.file?.max_bytes;
  const upload = (file: File): Promise<Uploaded> => {
    if (typeof send === "function") return send(file);
    if (!service) throw new Error("<FileField> must be inside <VardUi> to send to a command.");
    return service.client.files.upload(send.command, send.input, file);
  };

  const change = (key: string, more: Partial<Held>) =>
    setHeld((now) => now.map((one) => (one.key === key ? { ...one, ...more } : one)));
  // One at a time: the next one that waits is sent when the one before has an answer.
  const sending = held.find((one) => one.state === "sending");
  const waiting = held.find((one) => one.state === "waiting");
  const latest = useRef({ upload, onChange });
  latest.current = { upload, onChange };
  const there = useRef(true);
  useEffect(() => {
    there.current = true;
    return () => {
      there.current = false;
    };
  }, []);
  // The files are the ones of who chose them. Another user who signs in finds none.
  const who = service?.who;
  const using = useRef(who);
  useEffect(() => {
    if (using.current === who) return;
    using.current = who;
    setHeld([]);
  }, [who]);
  const nextKey = sending ? undefined : waiting?.key;
  useEffect(() => {
    if (nextKey === undefined) return;
    const one = held.find(({ key }) => key === nextKey)!;
    change(nextKey, { state: "sending" });
    const run = async () => {
      try {
        const sent = await latest.current.upload(one.file);
        if (!there.current || using.current !== who) return;
        // It can have been taken away while it was on its way.
        if (!now.current.some(({ key }) => key === nextKey)) return;
        setHeld((now) => now.filter(({ key }) => key !== nextKey));
        const { file, filename } = sent;
        latest.current.onChange((files) => [...files, { file, filename, size: one.size }]);
      } catch (failure) {
        if (!there.current) return;
        const error = errorText(
          failure ?? new Error("failed"),
          words,
          undefined,
          service?.ownError,
        );
        change(nextKey, { state: "failed", error, again: true });
      }
    };
    void run();
  }, [nextKey]);

  const busy = held.length > 0;
  const told = useRef(onBusy);
  told.current = onBusy;
  useEffect(() => {
    if (!busy) return;
    told.current?.(true);
    return () => told.current?.(false);
  }, [busy]);

  const still = props.disabled || props.readOnly;
  const take = (given: ArrayLike<File> | null | undefined) => {
    const files = Array.from(given ?? []);
    if (still || files.length === 0) return;
    const room = max - value.length - held.length;
    setTooMany(files.length > room);
    const added = files.slice(0, Math.max(0, room)).map((file): Held => {
      const why = fileRefused(file, accept, most);
      const refused =
        why &&
        {
          kind: fill(words.fileWrongKind, { n: fileKinds(accept, words) }),
          size: fill(words.fileTooLarge, { n: formatBytes(most ?? 0, language) }),
        }[why];
      return {
        key: `${made}-${count.current++}`,
        file,
        name: fileName(file.name),
        size: file.size,
        state: refused ? "failed" : "waiting",
        error: refused || undefined,
      };
    });
    setHeld((now) => [...now, ...added]);
  };
  const rules = [
    accept.length ? fileKinds(accept, words) : "",
    most === undefined
      ? ""
      : fill(max > 1 ? words.fileMostEach : words.fileMost, { n: formatBytes(most, language) }),
    max > 1 ? fill(words.tooManyFiles, { n: max }).replace(/\.$/, "") : "",
  ].filter(Boolean);
  const full = value.length + held.length >= max;
  const all: FieldFile[] = [
    ...value.map(
      (one, index): FieldFile => ({
        key: `${index} ${one.file}`,
        name: fileName(one.filename),
        size: one.size,
        state: "sent",
      }),
    ),
    ...held,
  ];
  return (
    <Framed {...around} own={tooMany ? fill(words.tooManyFiles, { n: max }) : null}>
      {({ shared }) => (
        <div className="vui-file-field">
          {!props.readOnly && (
            // biome-ignore lint/a11y/noStaticElementInteractions: a file is dropped on it. The keyboard has the field inside it.
            <div
              className={over ? "vui-drop vui-over" : "vui-drop"}
              onDragOver={(event: DragEvent) => {
                // Without this the browser opens the file in the place of the page.
                event.preventDefault();
                if (!still) setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(event: DragEvent) => {
                event.preventDefault();
                setOver(false);
                take(event.dataTransfer?.files);
              }}
            >
              <Icon name="upload" />
              <span>{max > 1 ? words.dropFiles : words.dropFile}</span>
              <FileChooser
                {...shared}
                aria-describedby={
                  [rules.length ? `${shared.id}-rules` : "", shared["aria-describedby"]]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                readOnly={undefined}
                ref={input}
                multiple={max > 1}
                accept={accept.join(",") || undefined}
                aria-disabled={full || undefined}
                onClick={(event) => {
                  if (!full) return;
                  event.preventDefault();
                  setTooMany(true);
                }}
                onChange={(event) => {
                  take(event.target.files);
                  // The same file can be chosen again after it was taken away.
                  if (input.current) input.current.value = "";
                }}
              />
              {rules.length > 0 && (
                <span id={`${shared.id}-rules`} className="vui-muted">
                  {rules.join(" · ")}
                </span>
              )}
            </div>
          )}
          {props.readOnly && all.length === 0 && <span className="vui-muted">{words.none}</span>}
          <FileList
            label={frame.label}
            files={all}
            onRemove={
              still
                ? undefined
                : (file) => {
                    setTooMany(false);
                    if (all.length === 1) input.current?.focus();
                    if (held.some(({ key }) => key === file.key)) {
                      setHeld((now) => now.filter(({ key }) => key !== file.key));
                      return;
                    }
                    const index = all.indexOf(file);
                    const gone = value[index];
                    onChange((files) => files.filter((one) => one !== gone));
                  }
            }
            onRetry={(file) => change(file.key, { state: "waiting", error: undefined })}
          />
        </div>
      )}
    </Framed>
  );
}
