import { uiPerformance } from "../../../profiling/UIPerformance";
/** Coalesce committed service events; hidden/disposed workspaces do no work. */
export class EventViewBinding {
  private unsubscribe: (() => void) | undefined;
  private pending = false;
  private generation = 0;
  readonly metrics = { notifications: 0, refreshes: 0 };
  constructor(
    private subscribe: (listener: () => void) => () => void,
    private refresh: () => void,
  ) {}
  activate(): void {
    if (this.unsubscribe) return;
    const generation = ++this.generation;
    this.unsubscribe = this.subscribe(() => {
      this.metrics.notifications++;
      uiPerformance.count("inventory.events");
      if (this.pending) {
        uiPerformance.count("inventory.coalesced");
        return;
      }
      this.pending = true;
      queueMicrotask(() => {
        if (generation !== this.generation || !this.pending) return;
        this.pending = false;
        this.metrics.refreshes++;
        uiPerformance.count("inventory.eventRefreshes");
        this.refresh();
      });
    });
  }
  /** A synchronous user action already refreshed the same committed state. */
  consume(): void {
    if (this.pending) uiPerformance.count("inventory.consumedByAction");
    this.pending = false;
  }
  deactivate(): void {
    if (this.pending) uiPerformance.count("inventory.cancelledOnClose");
    this.generation++;
    this.pending = false;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }
}
