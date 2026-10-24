import { useLayoutEffect, useRef } from "react";

/** React owns the host; the existing controller exclusively owns its contents. */
export function LegacyIsland({ nodes }: { nodes: readonly HTMLElement[] }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    host.current!.append(...nodes);
    return () => {
      for (const node of nodes) node.remove();
    };
  }, [nodes]);
  return <div ref={host} style={{ display: "contents" }} data-legacy-ui-island="" />;
}
