import { useSyncExternalStore } from "react";
import { gameUIStore } from "./bridge/GameUIStore";
import type { SkillsStore } from "./features/skills/SkillsStore";
import { SkillsPanel } from "./features/skills/SkillsPanel";

interface GameUIProps {
  skillsStore?: SkillsStore;
}

export function GameUI({skillsStore}: GameUIProps) {
  const {activePanel} = useSyncExternalStore(
    gameUIStore.subscribe,
    gameUIStore.getSnapshot,
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-50">
      {/* Status React */ }
      <div
        className="absolute top-4 left-1/2 -translate-x-1/2 rounded-lg border border-white/20 bg-black/70 px-4 py-2 text-sm font-medium text-white">
        React UI connected ✓ | Panel: { activePanel }
      </div>

      {/* Przyciski testowe */ }
      <div className="pointer-events-auto absolute top-16 left-1/2 flex -translate-x-1/2 gap-2">
        <button
          type="button"
          className="rounded bg-slate-800 px-4 py-2 text-white"
          onClick={ () => gameUIStore.setActivePanel("inventory") }
        >
          Inventory
        </button>

        <button
          type="button"
          className="rounded bg-slate-800 px-4 py-2 text-white"
          onClick={ () => gameUIStore.setActivePanel("skills") }
        >
          Skills
        </button>

        <button
          type="button"
          className="rounded bg-slate-800 px-4 py-2 text-white"
          onClick={ () => gameUIStore.setActivePanel("none") }
        >
          Close
        </button>
      </div>

      {/* Skills Panel */ }
      {activePanel === "skills" && skillsStore && (
        <div
          className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              gameUIStore.setActivePanel("none");
            }
          }}
        >
          <SkillsPanel
            store={skillsStore}
            onClose={() => gameUIStore.setActivePanel("none")}
          />
        </div>
      )}
    </div>
  );
}