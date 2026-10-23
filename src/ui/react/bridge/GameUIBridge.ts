export type GameUIEvent =
  | "inventory:changed"
  | "player:changed"
  | "progression:changed"
  | "panel:changed";

type Listener = () => void;

export class GameUIBridge {
  private listeners = new Map<GameUIEvent, Set<Listener>>();

  subscribe(event: GameUIEvent, listener: Listener): () => void {
    let subscribers = this.listeners.get(event);

    if (!subscribers) {
      subscribers = new Set();
      this.listeners.set(event, subscribers);
    }

    subscribers.add(listener);

    return () => {
      subscribers.delete(listener);

      if (subscribers.size === 0) {
        this.listeners.delete(event);
      }
    };
  }

  emit(event: GameUIEvent): void {
    this.listeners.get(event)?.forEach((listener) => listener());
  }

  dispose(): void {
    this.listeners.clear();
  }
}