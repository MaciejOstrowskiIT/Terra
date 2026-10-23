import { StateView, type Schema } from "@colyseus/schema";
import { ClientState, type Client } from "@colyseus/core";
interface Shared {
  view: StateView;
  users: Set<string>;
}
interface Subscription {
  client: Client;
  key: string;
  view: StateView;
  entities: ReadonlyMap<string, Schema>;
  known: ReadonlyMap<string, Schema>;
  shared?: Shared;
}
/** Identical public sets share encoding only AFTER a private transition patch.
 * A previously drained shared view cannot bootstrap an entering client. */
export class SharedViews {
  private entries = new Map<string, Shared>();
  private subscriptions = new Map<string, Subscription>();
  private instances = new WeakMap<Schema, number>();
  private nextInstance = 0;
  get size(): number {
    return (
      this.entries.size +
      [...this.subscriptions.values()].filter((s) => !s.shared).length
    );
  }
  assign(client: Client, entities: ReadonlyMap<string, Schema>): void {
    const key = [...entities]
      .map(([id, entity]) => {
        let instance = this.instances.get(entity);
        if (instance === undefined) {
          instance = ++this.nextInstance;
          this.instances.set(entity, instance);
        }
        return `${id}#${instance}`;
      })
      .sort()
      .join("|");
    const old = this.subscriptions.get(client.sessionId);
    if (old?.key === key) {
      old.client = client;
      client.view = old.view;
      return;
    }
    const known = old?.known ?? new Map<string, Schema>();
    if (old) this.detach(old);
    const view = new StateView();
    for (const entity of entities.values()) view.add(entity);
    for (const [id, entity] of known)
      if (!entities.has(id)) view.remove(entity);
    client.view = view;
    this.subscriptions.set(client.sessionId, {
      client,
      key,
      view,
      entities: new Map(entities),
      known,
    });
  }
  /** Called after the stock serializer drains the actual joined clients. */
  commit(): void {
    for (const sub of this.subscriptions.values()) {
      if (
        sub.shared ||
        sub.client.state !== ClientState.JOINED ||
        sub.view.changes.size
      )
        continue;
      sub.known = sub.entities;
      let shared = this.entries.get(sub.key);
      if (!shared) {
        shared = { view: sub.view, users: new Set() };
        this.entries.set(sub.key, shared);
      } else if (shared.view !== sub.view) sub.view.dispose();
      shared.users.add(sub.client.sessionId);
      sub.shared = shared;
      sub.view = shared.view;
      sub.client.view = shared.view;
    }
  }
  private detach(sub: Subscription): void {
    if (sub.shared) {
      sub.shared.users.delete(sub.client.sessionId);
      if (!sub.shared.users.size) {
        sub.shared.view.dispose();
        this.entries.delete(sub.key);
      }
    } else sub.view.dispose();
  }
  release(client: Client): void {
    const sub = this.subscriptions.get(client.sessionId);
    if (!sub) return;
    this.detach(sub);
    this.subscriptions.delete(client.sessionId);
    client.view = undefined;
  }
}
