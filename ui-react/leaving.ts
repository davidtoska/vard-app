// What is lost when the user leaves, and the question before it is. It is asked once for all that
// is typed on a screen, whatever they leave it with: a link, the button of the browser, or a close.
import type { Text } from "./core.ts";

/** Something on the screen that is lost when the user leaves. */
export interface Guard {
  /** Whether there is something to lose now. It is asked when the user is about to leave. */
  holds(): boolean;
  /** What is lost, in the words of the question. */
  text?: Text;
}

/** What the user is asked before they leave. */
export interface Leave {
  text?: Text;
  /** They leave all the same. */
  go(): void;
}

/** What a field shows of its value: itself, or a tag or a file in its list. */
const WRITTEN =
  "input, select, textarea, [contenteditable], .vui-tag, .vui-file-name > :first-child";

/**
 * What is written on the page now. A command keeps it from when it was sent, so that what was
 * written later is known from what is on its way.
 */
export function writtenNow(): string {
  return JSON.stringify(
    Array.from(document.querySelectorAll(WRITTEN), (one) => {
      const { type, checked, value } = one as HTMLInputElement;
      return type === "checkbox" || type === "radio" ? checked : (value ?? one.textContent);
    }),
  );
}

export class Leaving {
  /** The question that is open. */
  asked: Leave | null = null;
  private guards = new Set<Guard>();
  private listeners = new Set<() => void>();

  add(guard: Guard): () => void {
    this.guards.add(guard);
    return () => void this.guards.delete(guard);
  }
  private holding(): Guard | undefined {
    return [...this.guards].find((guard) => guard.holds());
  }
  holds(): boolean {
    return this.holding() !== undefined;
  }
  /** Goes at once when nothing is lost by it, and otherwise when the user says so. */
  ask(go: () => void): void {
    const guard = this.holding();
    if (guard) this.set({ text: guard.text, go });
    else go();
  }
  answer(leaves: boolean): void {
    const { asked } = this;
    this.set(null);
    if (leaves) asked?.go();
  }
  private set(asked: Leave | null): void {
    this.asked = asked;
    for (const listener of [...this.listeners]) listener();
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
}
