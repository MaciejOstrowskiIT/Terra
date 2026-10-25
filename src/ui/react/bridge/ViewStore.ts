import { uiPerformance } from "../../../profiling/UIPerformance";
/** Cached presentation snapshots. Gameplay services stay outside React. */
export class ViewStore<T> {
  private listeners = new Set<() => void>();
  constructor(private snapshot: T) {}
  getSnapshot = (): T => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  publish(snapshot: T): void {
    if (snapshot === this.snapshot) {
      uiPerformance.count("snapshots.skipped");
      return;
    }
    uiPerformance.count("snapshots.published");
    this.snapshot = snapshot;
    for (const listener of this.listeners) listener();
  }
}
