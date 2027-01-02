// Asks before the user leaves what they have typed.
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useBase } from "./base.tsx";
import type { Text } from "./core.ts";
import { ConfirmDialog } from "./overlay.tsx";

/**
 * Guards what is on the screen while `active`. `holds` is asked at the very moment the user leaves,
 * for what is known only then, such as whether a command has answered.
 */
export function useGuard(active: boolean, holds: () => boolean, text?: Text): void {
  const { leaving } = useBase();
  const latest = useRef({ holds, text });
  latest.current = { holds, text };
  useEffect(() => {
    if (!active) return;
    const remove = leaving.add({
      holds: () => latest.current.holds(),
      get text() {
        return latest.current.text;
      },
    });
    // The browser asks in its own words when the page is closed, or loaded again.
    const onClose = (event: BeforeUnloadEvent) => {
      if (!latest.current.holds()) return;
      event.preventDefault();
      // Some browsers only ask when this is set.
      event.returnValue = "unsaved";
    };
    window.addEventListener("beforeunload", onClose);
    return () => {
      remove();
      window.removeEventListener("beforeunload", onClose);
    };
  }, [active, leaving]);
}

/**
 * Asks the user before what they have typed is lost: `useLeaveGuard(changed)`. It asks when they go
 * to another screen in the app, and the browser asks when the page is closed. A `Form` does this
 * itself.
 *
 * For what is lost in another way, such as a dialog with fields that is closed, use what is
 * returned: `leave(close)` closes at once when nothing is typed, and asks otherwise.
 */
export function useLeaveGuard(changed: boolean, text?: Text): (go: () => void) => void {
  const { leaving } = useBase();
  const now = useRef(changed);
  now.current = changed;
  useGuard(changed, () => now.current, text);
  return useCallback((go) => (now.current ? leaving.ask(go) : go()), [leaving]);
}

/** The question, when it is asked. */
export function LeaveQuestion() {
  const { leaving, words, language } = useBase();
  const get = () => leaving.asked;
  const asked = useSyncExternalStore(leaving.subscribe, get, get);
  if (!asked) return null;
  return (
    <div className="vui-app" lang={language}>
      <ConfirmDialog
        open
        title={words.unsavedTitle}
        text={asked.text ?? words.unsaved}
        confirmLabel={words.leave}
        cancelLabel={words.stay}
        emphasis="danger"
        onConfirm={() => leaving.answer(true)}
        onCancel={() => leaving.answer(false)}
      />
    </div>
  );
}
