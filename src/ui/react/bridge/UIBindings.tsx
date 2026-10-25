import {
  createElement,
  useSyncExternalStore,
  type ReactNode,
  type CSSProperties,
} from "react";
import { ViewStore } from "./ViewStore";

interface ElementView {
  text?: string;
  hidden?: boolean;
  disabled?: boolean;
  classes: Record<string, boolean>;
  styles: CSSProperties;
  attributes: Record<string, string>;
}
const cells = new Map<string, ViewStore<ElementView>>();
function cell(id: string): ViewStore<ElementView> {
  let value = cells.get(id);
  if (!value) {
    value = new ViewStore<ElementView>({
      classes: {},
      styles: {},
      attributes: {},
    });
    cells.set(id, value);
  }
  return value;
}
/** Small independent subscriptions: telemetry never re-renders the app shell. */
export const uiBindings = {
  text(id: string, text: string): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.text !== text) s.publish({ ...v, text });
  },
  hidden(id: string, hidden: boolean): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.hidden !== hidden) s.publish({ ...v, hidden });
  },
  disabled(id: string, disabled: boolean): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.disabled !== disabled) s.publish({ ...v, disabled });
  },
  class(id: string, name: string, enabled: boolean): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.classes[name] !== enabled)
      s.publish({ ...v, classes: { ...v.classes, [name]: enabled } });
  },
  style(id: string, name: keyof CSSProperties, value: string): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.styles[name] !== value)
      s.publish({ ...v, styles: { ...v.styles, [name]: value } });
  },
  attribute(id: string, name: string, value: string): void {
    const s = cell(id),
      v = s.getSnapshot();
    if (v.attributes[name] !== value)
      s.publish({ ...v, attributes: { ...v.attributes, [name]: value } });
  },
};
export function BoundElement({
  as,
  id,
  children,
  className = "",
  style,
  hidden,
  ...props
}: {
  as: string;
  id: string;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  hidden?: boolean;
  [key: string]: unknown;
}) {
  const store = cell(id),
    view = useSyncExternalStore(
      store.subscribe,
      store.getSnapshot,
      store.getSnapshot,
    );
  const classes = new Set(className.split(/\s+/).filter(Boolean));
  for (const [name, enabled] of Object.entries(view.classes)) {
    if (enabled) classes.add(name);
    else classes.delete(name);
  }
  return createElement(
    as,
    {
      ...props,
      ...view.attributes,
      ...(view.disabled === undefined ? {} : { disabled: view.disabled }),
      id,
      className: [...classes].join(" ") || undefined,
      style: { ...style, ...view.styles },
      hidden: view.hidden ?? hidden,
    },
    view.text ?? children,
  );
}
