import { createRoot } from "react-dom/client";
import type { SkillsStore } from "./features/skills/SkillsStore";
import { GameUI } from "./GameUI";

let root: ReturnType<typeof createRoot> | undefined;

export function mountGameUI(skillsStore?: SkillsStore): void {
  if (root) return;

  const container = document.createElement("div");
  container.id = "react-ui";
  document.body.appendChild(container);

  root = createRoot(container);
  root.render(<GameUI skillsStore={skillsStore} />);
}

export function unmountGameUI(): void {
  root?.unmount();
  root = undefined;
  document.getElementById("react-ui")?.remove();
}

export function connectSkillsStore(skillsStore: SkillsStore): void {
  if (!root) {
    mountGameUI(skillsStore);
    return;
  }

  root.render(<GameUI skillsStore={skillsStore} />);
}