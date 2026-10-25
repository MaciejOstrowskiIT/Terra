import { useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";
import { ViewStore } from "../../bridge/ViewStore";
import { itemIcon } from "../../../ItemIcons";

export interface HotbarSlotView {
  id: string;
  name: string;
  icon: string;
  quantity: string;
  selected: boolean;
  durability: number | null;
}
function GatheringView({
  store,
  floats,
  onSelect,
}: {
  store: ViewStore<{
    slots: HotbarSlotView[];
    rewards: { id: number; text: string; offset: number }[];
  }>;
  floats: HTMLElement;
  onSelect: (index: number) => void;
}) {
  const view = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return (
    <>
      {view.slots.map((slot, i) => (
        <button
          key={i}
          type="button"
          className={`hotbar-slot${slot.selected ? " selected" : ""}`}
          data-item={slot.id}
          aria-pressed={slot.selected}
          aria-label={`Slot ${i + 1}: ${slot.name}`}
          title={`${i + 1} · ${slot.name}`}
          onClick={() => onSelect(i)}
        >
          <span className="slot-key">{i + 1}</span>
          <span className="item-icon">
            {slot.icon ? (
              <span dangerouslySetInnerHTML={{ __html: itemIcon(slot.icon) }} />
            ) : (
              <span className="empty-slot">·</span>
            )}
          </span>
          <span className="slot-quantity">{slot.quantity}</span>
          <span
            className="hotbar-durability"
            hidden={slot.durability === null}
            style={{ width: `${slot.durability ?? 0}%` }}
          />
        </button>
      ))}
      {createPortal(
        view.rewards.map((r) => (
          <span
            key={r.id}
            className="resource-float floating"
            style={{ marginLeft: r.offset }}
          >
            {r.text}
          </span>
        )),
        floats,
      )}
    </>
  );
}
export function mountGatheringView(onSelect: (index: number) => void) {
  const host = document.getElementById("hotbar")!,
    floats = document.getElementById("resource-floats")!;
  const root = createRoot(host, "GatheringView"),
    store = new ViewStore<{
      slots: HotbarSlotView[];
      rewards: { id: number; text: string; offset: number }[];
    }>({ slots: [], rewards: [] });
  let serial = 0;
  flushSync(() =>
    root.render(
      <GatheringView store={store} floats={floats} onSelect={onSelect} />,
    ),
  );
  return {
    slots(slots: HotbarSlotView[]) {
      store.publish({ ...store.getSnapshot(), slots });
    },
    reward(text: string) {
      const id = ++serial;
      store.publish({
        ...store.getSnapshot(),
        rewards: [
          ...store.getSnapshot().rewards.slice(-7),
          { id, text, offset: ((id % 3) - 1) * 36 },
        ],
      });
    },
    clear() {
      store.publish({ ...store.getSnapshot(), rewards: [] });
    },
    dispose() {
      root.unmount();
    },
  };
}
