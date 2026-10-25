import { Profiler, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { uiPerformance } from "../../../profiling/UIPerformance";

/** One profiler boundary per actual React root, including updates from subscriptions. */
export function createUIRoot(
  container: Element | DocumentFragment,
  name: string,
) {
  const root = createRoot(container);
  return {
    render(children: ReactNode): void {
      root.render(
        <Profiler
          id={name}
          onRender={(id, phase, actualDuration) => {
            uiPerformance.record(`react.${id}`, actualDuration);
            uiPerformance.count(`react.${id}.${phase}`);
          }}
        >
          {children}
        </Profiler>,
      );
    },
    unmount(): void {
      root.unmount();
    },
  };
}
