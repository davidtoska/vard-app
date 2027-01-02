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
