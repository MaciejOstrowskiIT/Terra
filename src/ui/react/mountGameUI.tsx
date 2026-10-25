import { createUIRoot as createRoot } from "./bridge/createUIRoot";
import type { SkillsStore } from "./features/skills/SkillsStore";
import { GameUI } from "./GameUI";
import { GameUIController } from "./bridge/GameUIController.ts";

let root: ReturnType<typeof createRoot> | undefined;
let controller: GameUIController | undefined;

export function mountGameUI(
  skillsStore?: SkillsStore,
  uiController?: GameUIController,
): void {
  if (root) return;

  controller = uiController ?? new GameUIController();

  const container = document.createElement("div");
  container.id = "react-ui";
  document.body.appendChild(container);

  root = createRoot(container, "mountGameUI");
  root.render(<GameUI skillsStore={skillsStore} controller={controller} />);
}

export function unmountGameUI(): void {
  root?.unmount();
  root = undefined;
  document.getElementById("react-ui")?.remove();
  controller?.openMainMenu();
  controller = undefined;
}

export function connectSkillsStore(
  skillsStore: SkillsStore,
  uiController: GameUIController,
  onClosePanel: () => void,
  actions?: { onToggleSkills: () => void; onToggleInventory: () => void },
): void {
  controller = uiController;

  if (!root) {
    const container = document.createElement("div");
    container.id = "react-ui";
    document.body.appendChild(container);
    root = createRoot(container, "mountGameUI");
  }

  root.render(
    <GameUI
      skillsStore={skillsStore}
      controller={uiController}
      onClosePanel={onClosePanel}
      onToggleSkills={actions?.onToggleSkills}
      onToggleInventory={actions?.onToggleInventory}
    />,
  );
}
