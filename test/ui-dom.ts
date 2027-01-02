// A document that is just enough for React to show the components of ui-react/ in a test: nodes,
// attributes, events and the keyboard's place. Nothing is laid out, and nothing is drawn.
//
// `installDom()` must run before `react-dom/client` is loaded: React looks for a document once.

type Listener = (event: any) => void;

export class FakeNode {
  nodeType: number;
  nodeName: string;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  ownerDocument!: FakeDocument;
  nodeValue: string | null = null;
  private listeners = new Map<string, Set<Listener>>();

  constructor(nodeType: number, nodeName: string) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
  }

  /** A failed assertion names the node, and does not print the whole document. */
  [Symbol.for("nodejs.util.inspect.custom")](): string {
    const id = this instanceof FakeElement && this.id ? ` id="${this.id}"` : "";
    return `<${this.nodeName.toLowerCase()}${id}>`;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }
  get nextSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) + 1] ?? null;
  }
  get previousSibling(): FakeNode | null {
    const all = this.parentNode?.childNodes ?? [];
    return all[all.indexOf(this) - 1] ?? null;
  }
  get parentElement(): FakeNode | null {
    return this.parentNode?.nodeType === 1 ? this.parentNode : null;
  }

  appendChild<T extends FakeNode>(child: T): T {
    return this.insertBefore(child, null);
  }
  insertBefore<T extends FakeNode>(child: T, before: FakeNode | null): T {
    child.parentNode?.removeChild(child);
    const at = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(at < 0 ? this.childNodes.length : at, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild<T extends FakeNode>(child: T): T {
    const at = this.childNodes.indexOf(child);
    if (at >= 0) this.childNodes.splice(at, 1);
    child.parentNode = null;
    // The keyboard is not left at something that is gone.
    const active = this.ownerDocument?.activeElement;
    if (active && (active === child || child.contains(active))) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
    return child;
  }
  contains(other: FakeNode | null): boolean {
    for (let node = other; node; node = node.parentNode) if (node === this) return true;
    return false;
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue ?? "";
    return this.childNodes.map((child) => child.textContent).join("");
  }
  set textContent(text: string) {
    if (this.nodeType === 3) {
      this.nodeValue = text;
      return;
    }
    for (const child of [...this.childNodes]) this.removeChild(child);
    if (text !== "") this.appendChild(this.ownerDocument.createTextNode(text));
  }

  addEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    const key = `${type} ${capture}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key)!.add(listener);
  }
  removeEventListener(type: string, listener: Listener, options?: boolean | { capture?: boolean }) {
    const capture = typeof options === "boolean" ? options : Boolean(options?.capture);
    this.listeners.get(`${type} ${capture}`)?.delete(listener);
  }
  /** Calls the listeners for an event at this node, in the order a browser does. */
  hear(event: any, capture: boolean) {
    for (const listener of [...(this.listeners.get(`${event.type} ${capture}`) ?? [])]) {
      event.currentTarget = this;
      listener(event);
    }
  }
}

export class FakeElement extends FakeNode {
  tagName: string;
  namespaceURI = "http://www.w3.org/1999/xhtml";
  attributes = new Map<string, string>();
  style: Record<string, unknown> = { setProperty() {}, removeProperty() {} };
  // Own properties, and not accessors: React then takes every event as a change.
  value = "";
  type = "";
  checked = false;
  selected = false;
  files: unknown[] | null = null;

  constructor(tag: string) {
    super(1, tag.toUpperCase());
    this.tagName = tag.toUpperCase();
  }

  get localName(): string {
    return this.tagName.toLowerCase();
  }
  get id(): string {
    return this.getAttribute("id") ?? "";
  }
  /** What a text field of several lines starts with is the text inside it. */
  get defaultValue(): string {
    return this.localName === "textarea" ? this.textContent : (this.getAttribute("value") ?? "");
  }
  set defaultValue(value: string) {
    if (this.localName === "textarea") this.textContent = value;
    else this.setAttribute("value", value);
  }
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  get open(): boolean {
    return this.hasAttribute("open");
  }
  set open(open: boolean) {
    if (open) this.setAttribute("open", "");
    else this.removeAttribute("open");
  }
  get options(): FakeElement[] {
    return this.querySelectorAll("option");
  }

  /** The name of an attribute as a browser keeps it: in HTML, `maxLength` is `maxlength`. */
  private attr(name: string): string {
    return this.namespaceURI === "http://www.w3.org/1999/xhtml" ? name.toLowerCase() : name;
  }
  setAttribute(name: string, value: unknown) {
    this.attributes.set(this.attr(name), String(value));
    // What is disabled cannot have the keyboard: a browser takes it away.
    if (name === "disabled") this.blur();
    if (name === "value" && this.localName === "option") this.value = String(value);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(this.attr(name)) ?? null;
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(this.attr(name));
  }
  removeAttribute(name: string) {
    this.attributes.delete(this.attr(name));
  }

  get elements(): FakeElement[] {
    const found: FakeElement[] = [];
    const walk = (node: FakeNode) => {
      for (const child of node.childNodes) {
        if (child instanceof FakeElement) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  /**
   * A selector here is made of tag names, `[attr]`, `[attr="value"]`, `.class` and
   * `:focus-visible`, such as `input[type="radio"]`, with commas between several of them.
   */
  matches(selector: string): boolean {
    return selector.split(",").some((part) => {
      const all = part.trim().match(/\[[\w-]+(?:="[^"]*")?\]|[.:]?[\w-]+/g) ?? [];
      return all.length > 0 && all.every((one) => this.matchesOne(one));
    });
  }
  private matchesOne(one: string): boolean {
    // There is no pointer here: the keyboard is what brought the focus.
    if (one === ":focus-visible") return this.ownerDocument.activeElement === this;
    const attr = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(one);
    if (attr) {
      return attr[2] === undefined
        ? this.hasAttribute(attr[1]!)
        : this.getAttribute(attr[1]!) === attr[2];
    }
    if (one.startsWith(".")) {
      return (this.getAttribute("class") ?? "").split(" ").includes(one.slice(1));
    }
    return this.localName === one;
  }
  /** The element itself, or the nearest one around it, that matches. */
  closest(selector: string): FakeElement | null {
    for (let node: FakeNode | null = this; node; node = node.parentNode) {
      if (node instanceof FakeElement && node.matches(selector)) return node;
    }
    return null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.elements.filter((element) => element.matches(selector));
  }
  querySelector<T = FakeElement>(selector: string): T | null {
    return (this.querySelectorAll(selector)[0] as T | undefined) ?? null;
  }

  focus() {
    if (!this.disabled) this.ownerDocument.activeElement = this;
  }
  blur() {
    if (this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body;
    }
  }
  click() {
    fire(this, "click");
  }
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }

  /** The element as HTML, with its attributes in the order they were set. */
  get outerHTML(): string {
    const plain = (text: string) =>
      text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
    const attrs = [...this.attributes].map(([name, value]) => ` ${name}="${plain(value)}"`);
    const inner = this.childNodes
      .map((child) =>
        child instanceof FakeElement ? child.outerHTML : plain(child.nodeValue ?? ""),
      )
      .join("");
    return `<${this.localName}${attrs.join("")}>${inner}</${this.localName}>`;
  }
}

export class FakeDocument extends FakeNode {
  documentElement: FakeElement;
  body: FakeElement;
  activeElement: FakeNode;
  defaultView: any;
  title = "";
  // React asks whether the document knows the event of a field that is typed in.
  oninput = null;

  constructor() {
    super(9, "#document");
    this.ownerDocument = this;
    this.documentElement = this.createElement("html");
    this.body = this.createElement("body");
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
    this.activeElement = this.body;
  }

  createElement(tag: string): FakeElement {
    const element = new FakeElement(tag);
    element.ownerDocument = this;
    return element;
  }
  createElementNS(namespace: string, tag: string): FakeElement {
    const element = this.createElement(tag);
    element.namespaceURI = namespace;
    return element;
  }
  createTextNode(text: string): FakeNode {
    const node = new FakeNode(3, "#text");
    node.ownerDocument = this;
    node.nodeValue = text;
    return node;
  }
  createComment(text: string): FakeNode {
    const node = new FakeNode(8, "#comment");
    node.ownerDocument = this;
    node.nodeValue = text;
    return node;
  }
  querySelector<T = FakeElement>(selector: string): T | null {
    return this.documentElement.querySelector<T>(selector);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.documentElement.querySelectorAll(selector);
  }
  getElementById(id: string): FakeElement | null {
    return this.documentElement.elements.find((element) => element.id === id) ?? null;
  }
}

/** Sends an event to an element: down to it, and up again, as a browser does. */
export function fire(target: FakeNode, type: string, init: Record<string, unknown> = {}) {
  const path: FakeNode[] = [];
  for (let node: FakeNode | null = target; node; node = node.parentNode) path.push(node);
  let stopped = false;
  const event: any = {
    type,
    target,
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    timeStamp: Date.now(),
    preventDefault() {
      event.defaultPrevented = true;
    },
    stopPropagation() {
      stopped = true;
    },
    ...init,
  };
  for (const node of [...path].reverse()) {
    if (!stopped) node.hear(event, true);
  }
  for (const node of path) {
    if (!stopped) node.hear(event, false);
  }
  return event;
}

export interface Dom {
  document: FakeDocument;
  window: any;
  /** Sets the address, as a user who follows a link does. */
  go(hash: string): void;
  /** Goes one step back, as the button of the browser does. */
  back(): void;
  /** Opens the address in a new window, with no history. Nothing that is shown hears of it. */
  open(hash: string): void;
  /** The user closes the page. Gives whether the browser would ask them first. */
  closing(): boolean;
}

/** Puts a document where React and the components look for one. */
export function installDom(): Dom {
  const document = new FakeDocument();
  const listeners = new Map<string, Set<Listener>>();
  const heard = (type: string) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    return listeners.get(type)!;
  };
  // The steps of the history, each with its address and what the page keeps with it.
  let steps: { hash: string; state: unknown }[] = [{ hash: "", state: null }];
  let now = 0;
  const moved = () => {
    for (const type of ["popstate", "hashchange"]) {
      for (const listener of [...heard(type)]) listener({ type });
    }
  };
  const step = (by: number) => {
    if (by === 0 || !steps[now + by]) return;
    now += by;
    moved();
  };
  const back = () => step(-1);
  const window: any = {
    document,
    location: {
      pathname: "/",
      search: "",
      get hash() {
        return steps[now]!.hash;
      },
      set hash(hash: string) {
        if (hash === steps[now]!.hash) return;
        steps = [...steps.slice(0, now + 1), { hash, state: null }];
        now++;
        moved();
      },
    },
    history: {
      back,
      go: step,
      get state() {
        return steps[now]!.state;
      },
      pushState(state: unknown) {
        steps = [...steps.slice(0, now + 1), { hash: steps[now]!.hash, state }];
        now++;
      },
      // As in a browser: the address may be another one, and nobody is told.
      replaceState(state: unknown, _title?: string, url?: string) {
        steps[now]!.state = state;
        if (url === undefined) return;
        const at = url.indexOf("#");
        steps[now]!.hash = at < 0 ? "" : url.slice(at);
      },
    },
    navigator: { languages: ["en"] },
    // What a browser keeps between two visits.
    localStorage: {
      kept: new Map<string, string>(),
      getItem(key: string) {
        return this.kept.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        this.kept.set(key, String(value));
      },
      clear() {
        this.kept.clear();
      },
    },
    HTMLElement: FakeElement,
    HTMLIFrameElement: class {},
    addEventListener: (type: string, listener: Listener) => heard(type).add(listener),
    removeEventListener: (type: string, listener: Listener) => heard(type).delete(listener),
    getSelection: () => null,
    scrollTo: () => {},
  };
  document.defaultView = window;
  const go = (hash: string) => {
    window.location.hash = hash;
  };
  const open = (hash: string) => {
    steps = [{ hash, state: null }];
    now = 0;
  };
  Object.assign(globalThis, {
    window,
    document,
    HTMLElement: FakeElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const closing = () => {
    let asks = false;
    const preventDefault = () => {
      asks = true;
    };
    const event = { type: "beforeunload", preventDefault };
    for (const listener of [...heard("beforeunload")]) listener(event);
    return asks;
  };
  return { document, window, go, back, open, closing };
}

/** What an element says, without its tags. */
export const textOf = (element: FakeNode | null) => element?.textContent ?? "";

/** Types in a field, or chooses in one, as a user does. */
export function typeIn(element: FakeElement, value: string) {
  element.value = value;
  fire(element, element.localName === "select" ? "change" : "input");
}
