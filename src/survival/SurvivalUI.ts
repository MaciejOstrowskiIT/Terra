import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import {
  createSurvivalView,
  mountSurvivalWorkspace,
} from "../ui/react/features/survival/SurvivalWorkspace";

/** Adapter only: the service owns needs/death, React owns their presentation. */
export class SurvivalUI {
  private elapsed = 1;
  private presentation: ReturnType<typeof mountSurvivalWorkspace>;
  constructor(
    private store: WorldMutationStore,
    onRespawn: () => void,
  ) {
    this.presentation = mountSurvivalWorkspace(
      createSurvivalView(store),
      onRespawn,
    );
  }
  update(dt: number): void {
    this.elapsed += dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    this.presentation.render(createSurvivalView(this.store));
  }
  dispose(): void {
    this.presentation.dispose();
  }
}
