import { useSyncExternalStore } from "react";
import { gameUIStore } from "./bridge/GameUIStore";
import type { SkillsStore } from "./features/skills/SkillsStore";
import { SkillsPanel } from "./features/skills/SkillsPanel";
import type { GameUIController } from "./bridge/GameUIController.ts";

interface GameUIProps {
  skillsStore?: SkillsStore;
  controller: GameUIController;
  onClosePanel?: () => void;
  onToggleSkills?: () => void;
  onToggleInventory?: () => void;
}

export function GameUI({
  skillsStore,
  onClosePanel,
  onToggleSkills,
  onToggleInventory,
}: GameUIProps) {
  const { activePanel } = useSyncExternalStore(
    gameUIStore.subscribe,
    gameUIStore.getSnapshot,
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-50">
      {import.meta.env.DEV &&
        new URLSearchParams(location.search).has("uiDebug") && (
          <>
            <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-lg border border-white/20 bg-black/70 px-4 py-2 text-sm font-medium text-white">
              React UI connected ✓ | Panel: {activePanel}
            </div>

            {/* Przyciski testowe */}
            <div className="pointer-events-auto absolute top-16 left-1/2 flex -translate-x-1/2 gap-2">
              <button
                type="button"
                className="rounded bg-slate-800 px-4 py-2 text-white"
                disabled={!onToggleInventory}
                onClick={onToggleInventory}
              >
                Inventory
              </button>

              <button
                type="button"
                className="rounded bg-slate-800 px-4 py-2 text-white"
                disabled={!onToggleSkills}
                onClick={onToggleSkills}
              >
                Skills
              </button>

              <button
                type="button"
                className="rounded bg-slate-800 px-4 py-2 text-white"
                onClick={() => onClosePanel?.()}
              >
                Close
              </button>
            </div>
          </>
        )}

      {/* Skills Panel */}
      {activePanel === "skills" && skillsStore && (
        <div
          className="react-game-panel pointer-events-auto fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              onClosePanel?.();
            }
          }}
        >
          <SkillsPanel store={skillsStore} onClose={() => onClosePanel?.()} />
        </div>
      )}
    </div>
  );
}
