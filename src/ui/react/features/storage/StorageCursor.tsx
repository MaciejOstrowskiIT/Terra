import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { flushSync } from "react-dom";
import { itemIcon } from "../../../ItemIcons";
/** Pointer position stays on the compositor; item content changes only on transactions. */
export function mountStorageCursor(host: HTMLElement) {
  const root = createRoot(host, "StorageCursor");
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
