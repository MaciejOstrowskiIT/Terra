import { useSyncExternalStore } from "react";
import { createUIRoot as createRoot } from "../../bridge/createUIRoot";
import { createPortal, flushSync } from "react-dom";
import type { WorldMutationStore } from "../../../../persistence/WorldMutationStore";
import { attributeKeys } from "../../../../progression/ProgressionRegistry";
import { itemRegistry } from "../../../../items/ItemRegistry";
import { itemMaximum } from "../../../../crafting/EquipmentStats";
import { ViewStore } from "../../bridge/ViewStore";
import { SkillsPanel } from "./SkillsPanel";
import type { SkillsStore } from "./SkillsStore";

export function progressionDetails(store: WorldMutationStore) {
  const a = store.attributes;
  return {
    attributes: attributeKeys
      .map((key) => ({
        name:
          key === "movement"
            ? "Movement speed"
            : key === "harvesting"
              ? "Harvesting efficiency"
              : key === "crafting"
                ? "Crafting speed"
                : key === "armor"
                  ? "Additional armor"
                  : key,
        value:
          key === "armor"
            ? `${Math.round(a[key] * 100)}%`
            : ["damage", "movement", "harvesting", "crafting"].includes(key)
              ? `${a[key].toFixed(2)}×`
              : String(Math.round(a[key])),
      }))
      .concat([
        { name: "Weapon base damage", value: a.weaponDamage.toFixed(1) },
        {
          name: "Equipment armor average",
          value: `${Math.round(a.armorRating * 100)}%`,
        },
      ]),
    equipment: [30 + store.selectedSlot, 37, 38, 39].map((slot, i) => {
      const item = store.inventory.get(slot);
      return {
        name: ["Weapon", "Head", "Chest", "Legs"][i],
        item: item
          ? (itemRegistry.get(item.itemId)?.name ?? item.itemId)
          : "Empty",
        durability:
          item?.durability === undefined
            ? "—"
            : `Durability ${Math.ceil(item.durability)} / ${itemMaximum(item)}`,
      };
    }),
    metrics: JSON.stringify(store.progression.metrics, null, 2),
    events: store.progression.events.length,
  };
}
interface ProgressionView {
  open: boolean;
  toast: string;
  launcher: string;
  details: ReturnType<typeof progressionDetails> | null;
}
function ProgressionWindow({
  viewStore,
  skills,
  close,
  toggle,
  grant,
  toastHost,
  launcherHost,
}: {
  viewStore: ViewStore<ProgressionView>;
  skills: SkillsStore;
  close: () => void;
  toggle: () => void;
  grant?: (skill: string) => void;
  toastHost: HTMLElement;
  launcherHost: HTMLElement;
}) {
  const view = useSyncExternalStore(viewStore.subscribe, viewStore.getSnapshot);
  const details = view.details;
  return (
    <>
      {view.open && (
        <div className="flex justify-center">
          <SkillsPanel
            store={skills}
            onClose={close}
            onGrantXP={grant}
            extra={
              details && (
                <aside>
                  <h2>Character</h2>
                  <dl>
                    {details.attributes.map((a) => (
                      <div key={a.name}>
                        <dt>{a.name}</dt>
                        <dd>{a.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <h2>Equipment</h2>
                  <div className="progression-equipment">
                    {details.equipment.map((e) => (
                      <div key={e.name}>
                        <strong>{e.name}</strong>
                        <b>{e.item}</b>
                        <small>{e.durability}</small>
                      </div>
                    ))}
                  </div>
                  <p>
                    Equip armor and change weapons in TAB. Armor protects by hit
                    location and damage type. Empty swings and cancelled jobs
                    give no XP.
                  </p>
                  {import.meta.env.DEV && (
                    <details>
                      <summary>Progression diagnostics</summary>
                      <pre>{details.metrics}</pre>
                      <p>Recent XP events: {details.events} / 64</p>
                      {!grant && <p>XP grants are disabled in multiplayer.</p>}
                    </details>
                  )}
                </aside>
              )
            }
          />
        </div>
      )}
      {createPortal(
        <div className="progression-toast" role="status" hidden={!view.toast}>
          {view.toast}
        </div>,
        toastHost,
      )}
      {createPortal(
        <button type="button" className="progression-launcher" onClick={toggle}>
          {view.launcher}
        </button>,
        launcherHost,
      )}
    </>
  );
}
export function mountProgressionWindow(
  host: HTMLElement,
  skills: SkillsStore,
  close: () => void,
  toggle: () => void,
  grant?: (skill: string) => void,
) {
  const toastHost = document.createElement("div"),
    launcherHost = document.createElement("div");
  toastHost.style.display = launcherHost.style.display = "contents";
  document.body.append(toastHost, launcherHost);
  const root = createRoot(host, "ProgressionWindow"),
    store = new ViewStore<ProgressionView>({
      open: false,
      toast: "",
      launcher: "Skills · K",
      details: null,
    });
  flushSync(() =>
    root.render(
      <ProgressionWindow
        viewStore={store}
        skills={skills}
        close={close}
        toggle={toggle}
        grant={grant}
        toastHost={toastHost}
        launcherHost={launcherHost}
      />,
    ),
  );
  return {
    patch(patch: Partial<ProgressionView>) {
      flushSync(() => store.publish({ ...store.getSnapshot(), ...patch }));
    },
    dispose() {
      root.unmount();
      toastHost.remove();
      launcherHost.remove();
    },
  };
}
