import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { itemIcon } from "../../../ItemIcons";
/** Pointer position stays on the compositor; item content changes only on transactions. */
export function mountStorageCursor(host: HTMLElement) {
  const root = createRoot(host);
  return {
    show(icon: string, quantity: number) {
      flushSync(() =>
        root.render(
          <>
            <span dangerouslySetInnerHTML={{ __html: itemIcon(icon) }} />
            <b>{quantity}</b>
          </>,
        ),
      );
    },
    dispose() {
      root.unmount();
    },
  };
}
