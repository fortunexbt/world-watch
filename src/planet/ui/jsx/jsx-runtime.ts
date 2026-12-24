// What the page's markup compiles to: plain descriptions of elements, and one function that makes the document match them.
// Text always goes in as text. Nothing here can write markup.
type On<E> = (e: E & { currentTarget: HTMLElement }) => void;
export interface Props {
  children?: Kid; key?: string | number; className?: string; style?: Record<string, string | number>;
  /** Called with the element after every paint, once it is in the document. */
  onPaint?: (e: any) => void;
  /** Takes the focus when the element first appears. */
  autoFocus?: boolean;
  onClick?: On<MouseEvent>; onSubmit?: On<SubmitEvent>; onInput?: (e: { currentTarget: HTMLInputElement }) => void; onKeyDown?: On<KeyboardEvent>;
  onPointerDown?: On<PointerEvent>; onPointerMove?: On<PointerEvent>; onPointerUp?: On<PointerEvent>; onPointerCancel?: On<PointerEvent>;
  [attribute: string]: unknown;
}
interface Tag { tag: string; props: Props; key?: string | number }
export type Kid = Tag | string | number | boolean | null | undefined | Kid[];
export namespace JSX {
  export type Element = Kid;
  export interface ElementChildrenAttribute { children: unknown }
  export interface IntrinsicAttributes { key?: string | number }
  export interface IntrinsicElements { [tag: string]: Props }
}

export const Fragment = (p: { children?: Kid }): Kid => p.children;
export const jsx = (tag: string | ((props: any) => Kid), props: Props, key?: string | number): Kid => (typeof tag === "string" ? { tag, props, key } : tag(props));
export { jsx as jsxs };

const shown = new WeakMap<Node, Props>(), keys = new WeakMap<Node, string>();
const flat = (kid: Kid): (Tag | string)[] => (Array.isArray(kid) ? kid.flatMap(flat) : kid === null || kid === undefined || typeof kid === "boolean" ? [] : [typeof kid === "object" ? kid : String(kid)]);

function set(e: HTMLElement, name: string, value: unknown) {
  if (name.startsWith("on")) (e as any)[name.toLowerCase()] = value ?? null;
  else if (name === "value") { if ((e as HTMLInputElement).value !== value) (e as HTMLInputElement).value = String(value); }
  // The page's policy refuses style attributes, and allows this.
  else if (name === "style") for (const [k, v] of Object.entries(value ?? {})) e.style.setProperty(k, String(v));
  else {
    const attribute = name === "className" ? "class" : name.toLowerCase();
    // An ARIA state is spelled out, and any other attribute that is off is absent.
    if (value === undefined || value === null || (value === false && !name.startsWith("aria-"))) e.removeAttribute(attribute);
    else e.setAttribute(attribute, value === true && !/^(aria|data)-/.test(name) ? "" : String(value));
  }
}

function fill(parent: Element, kids: (Tag | string)[], after: (() => void)[]) {
  const old = [...parent.childNodes], loose = old.filter((n) => !keys.has(n)), keyed = new Map(old.filter((n) => keys.has(n)).map((n) => [keys.get(n)!, n]));
  let from = 0;
  const next = kids.map((kid): ChildNode => {
    const name = typeof kid === "string" ? "#text" : kid.tag, key = typeof kid === "string" || kid.key === undefined ? null : `${name} ${kid.key}`;
    let node: ChildNode | undefined;
    if (key) node = keyed.get(key);
    else {
      const k = loose.findIndex((n, k) => k >= from && n.nodeName.toLowerCase() === name);
      if (k >= 0) { node = loose[k]; from = k + 1; }
    }
    const fresh = !node;
    node ??= typeof kid === "string" ? document.createTextNode(kid) : document.createElement(name);
    if (typeof kid === "string") { if (node.nodeValue !== kid) node.nodeValue = kid; return node; }
    if (key) keys.set(node, key);
    const e = node as HTMLElement, was = shown.get(e) ?? {}, { children, onPaint, autoFocus, ...now } = kid.props;
    for (const p of new Set([...Object.keys(was), ...Object.keys(now)])) if (was[p] !== now[p]) set(e, p, now[p]);
    shown.set(e, now);
    fill(e, flat(children), after);
    if (onPaint) after.push(() => onPaint(e));
    if (fresh && autoFocus) after.push(() => e.focus());
    return node;
  });
  const stay = new Set(next);
  for (const n of old) if (!stay.has(n)) n.remove();
  let place = parent.firstChild;
  for (const n of next) if (n === place) place = place.nextSibling; else parent.insertBefore(n, place);
}

/** Makes `root` hold exactly this, reusing what is already there, so focus, scroll and open details survive. */
export function paint(root: Element, kid: Kid) {
  const after: (() => void)[] = [], focused = document.activeElement;
  fill(root, flat(kid), after);
  if (focused !== document.activeElement && focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  for (const f of after) f();
}
