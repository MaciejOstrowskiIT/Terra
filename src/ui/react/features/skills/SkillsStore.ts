import type { ProgressionService } from "../../../../progression/ProgressionService";
import { createSkillsSnapshot } from "./createSkillsSnapshot";
import type { SkillsSnapshot } from "./types";

export class SkillsStore {
  private snapshot: SkillsSnapshot;
  private listeners = new Set<() => void>();
  private unsubscribeProgression: () => void;

  constructor(private progression: ProgressionService) {
    this.snapshot = createSkillsSnapshot(progression);

    this.unsubscribeProgression = progression.subscribe(() => {
      this.snapshot = createSkillsSnapshot(this.progression);
      this.listeners.forEach((listener) => listener());
    });
  }

  getSnapshot = (): SkillsSnapshot => {
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  dispose(): void {
    this.unsubscribeProgression();
    this.listeners.clear();
  }
  unlockPerk(id: string): { ok: boolean; error?: string } {
    return this.progression.unlock(id);
  }
}