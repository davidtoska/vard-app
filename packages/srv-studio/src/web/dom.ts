export type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, unknown> & { class?: string };

/** Creates an element. Text is always text, so nothing from a spec or a row can become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value as EventListener);
    else if (key in el) (el as unknown as Props)[key] = value;
    else if (key === "class") el.className = String(value);
    else if (value !== false) el.setAttribute(key, value === true ? "" : String(value));
  }
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (Array.isArray(c)) append(el, c);
    else if (c !== null && c !== undefined && c !== false) {
      el.append(c instanceof Node ? c : String(c));
    }
  }
}

export function fill(el: HTMLElement, ...children: Child[]): void {
  el.replaceChildren();
  append(el, children);
}

export const byId = (id: string): HTMLElement => document.getElementById(id)!;
export const code = (text: string): HTMLElement => h("code", {}, text);

export function option(value: string, label: string, selected: boolean): HTMLOptionElement {
  return h("option", { value, selected }, label);
}

/** The server's own explanation when a request is refused. */
export class ApiError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError("Studio svarer ikke. Kjører serveren fortsatt?");
  }
  const body = (await res.json()) as T & { message?: string };
  if (!res.ok) throw new ApiError(body.message ?? `HTTP ${res.status}`);
  return body;
}

export const getJson = <T>(path: string): Promise<T> => request<T>(path);

export function postJson<T>(
  path: string,
  body: unknown = {},
  headers: Record<string, string> = {},
): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

export const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;
