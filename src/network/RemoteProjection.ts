import {
  WorldMutationStore,
  type MutationRepository,
} from "../persistence/WorldMutationStore";
import type { WorldConfig } from "../world/types";
import type { GameCommand } from "./Protocol";
import type { PlayerGameplay, NearbyWorld } from "./GameplayState";
import type { MultiplayerSession } from "./MultiplayerSession";
import { samePayload } from "./SamePayload";
/** Read model for existing UI/renderers. Every UI mutation dispatches an intent;
 * this repository never reads or writes IndexedDB, and grants stay server-side. */
export class RemoteProjection {
  testAuthorized = false;
  readonly store: WorldMutationStore;
  private previous:
    | Pick<
        PlayerGameplay,
        "inventory" | "crafting" | "progression" | "progressionTelemetry"
      >
    | undefined;
  private appliedRevisions = [-1, -1, -1];
  constructor(private session: MultiplayerSession) {
    const repository: MutationRepository = {
      load: async () => null,
      save: async () => {},
      delete: async () => {},
      close: () => {},
    };
    this.store = new WorldMutationStore(repository);
  }
  async start(config: WorldConfig): Promise<void> {
    const s = this.store;
    this.previous = undefined;
    await s.loadSeed(config.seed, config);
    const request = (command: GameCommand) => {
      void this.session.command(command).then((r) => {
        s.notice = r.ok
          ? "Confirmed by server"
          : (r.error ?? "Action rejected");
        s.revision++;
      });
      return { ok: true };
    };
    s.inventory.move = (from, to, quantity, uid) =>
      request({ type: "moveItem", from, to, quantity, uid });
    s.inventory.quickTransfer = (from, uid) =>
      request({ type: "quickMove", from, uid });
    s.inventory.split = (from, to, quantity) =>
      request({ type: "split", from, to, quantity });
    s.inventory.returnCursor = (preferred) =>
      request({ type: "returnCursor", preferred });
    s.inventory.drop = (slot, quantity, uid) =>
      request({ type: "drop", slot, quantity, uid });
    s.inventory.add = () => ({
      ok: false,
      error: "Server-authoritative inventory",
    });
    s.inventory.recover = () => ({
      ok: false,
      error: "Local recovery is unavailable in multiplayer",
    });
    s.crafting.enqueue = (recipe, quantity = 1) =>
      request({ type: "craft", recipe, quantity });
    s.crafting.cancel = (job) => request({ type: "cancelCraft", job });
    s.crafting.update = () => {};
    s.buildings.place = (p) =>
      request({
        type: "build",
        building: p.type,
        position: p.position,
        yaw: p.yaw,
        snap: p.snap,
      });
    s.buildings.demolish = (target) => request({ type: "demolish", target });
    s.buildings.toggle = (target) => request({ type: "toggle", target });
    s.buildings.transfer = (
      target,
      from,
      source,
      to,
      destination,
      quantity,
      uid,
    ) =>
      request({
        type: "transfer",
        target,
        from,
        source,
        to,
        destination,
        quantity,
        uid,
      });
    s.buildings.quickTransfer = (target, from, source, uid) =>
      request({ type: "quickContainer", target, from, source, uid });
    s.buildings.removeEmptyLootBag = () => false;
    s.stations.enqueue = (target, recipe, quantity = 1) =>
      request({ type: "stationCraft", target, recipe, quantity });
    s.stations.supply = (target, recipe, quantity = 1) =>
      request({ type: "stationSupply", target, recipe, quantity });
    s.stations.cancel = (target, job) =>
      request({ type: "stationCancel", target, job });
    s.stations.upgradeStation = (target) =>
      request({ type: "upgradeStation", target });
    s.stations.improve = (target, slot, _uid, repair) =>
      request({
        type: "improve",
        target,
        slot,
        operation: repair ? "repair" : "upgrade",
      });
    s.selectSlot = (slot) => {
      request({ type: "select", slot });
    };
    s.survival.use = (slot) => {
      request({ type: "use", slot });
      return true;
    };
    s.survival.addFuel = (target) => {
      request({ type: "fire", target, operation: "fuel" });
      return true;
    };
    s.survival.toggleFire = (target) => {
      request({ type: "fire", target, operation: "toggle" });
      return true;
    };
    s.survival.cook = (target, item) => {
      request({ type: "fire", target, operation: "cook", item });
      return true;
    };
    s.survival.takeFireItem = (target) => {
      request({ type: "fire", target, operation: "take" });
      return true;
    };
    s.survival.respawn = () => {
      request({ type: "respawn" });
    };
    s.grantDeveloperLoadout = () => {
      s.notice = "Developer grants are disabled on shared servers";
    };
    s.progression.unlock = (perk) => request({ type: "unlockPerk", perk });
    s.progression.award = () => 0;
    this.session.onGameplay = (p) => this.player(p);
    if (this.session.gameplay) this.player(this.session.gameplay);
  }
  player(p: PlayerGameplay): void {
    const s = this.store;
    const previous = this.previous;
    const inventoryChanged =
      !previous ||
      this.appliedRevisions[0] !== s.inventory.revision ||
      !samePayload(previous.inventory, p.inventory);
    const craftingChanged =
      !previous ||
      this.appliedRevisions[1] !== s.crafting.revision ||
      !samePayload(previous.crafting, p.crafting);
    const progressionChanged =
      !previous ||
      this.appliedRevisions[2] !== s.progression.revision ||
      !samePayload(previous.progression, p.progression) ||
      !samePayload(previous.progressionTelemetry, p.progressionTelemetry);
    if (inventoryChanged) s.inventory.restore(p.inventory);
    s.selectedSlot = p.selectedSlot;
    this.testAuthorized = p.testTools?.authorized ?? false;
    s.buildings.freeBuild = p.testTools?.freeBuild ?? false;
    if (progressionChanged)
      s.progression.restore(p.progression, p.progressionTelemetry);
    s.refreshAttributes();
    s.survival.restore(p.survival, s.seed);
    if (craftingChanged) s.crafting.restore(p.crafting);
    this.previous = {
      inventory: inventoryChanged
        ? structuredClone(p.inventory)
        : previous!.inventory,
      crafting: craftingChanged
        ? structuredClone(p.crafting)
        : previous!.crafting,
      progression: progressionChanged
        ? structuredClone(p.progression)
        : previous!.progression,
      progressionTelemetry: progressionChanged
        ? structuredClone(p.progressionTelemetry)
        : previous!.progressionTelemetry,
    };
    this.appliedRevisions[0] = s.inventory.revision;
    this.appliedRevisions[1] = s.crafting.revision;
    this.appliedRevisions[2] = s.progression.revision;
    s.selectedSlot = p.selectedSlot;
    s.water = p.water;
    s.revision++;
    if (p.environment)
      Object.assign(s.survival, {
        ambient: p.environment.temperature,
        sheltered: p.environment.sheltered,
        heat: p.environment.heat,
        useRemaining: p.environment.useRemaining,
      });
    s.notifyInventory();
  }
  nearby(w: NearbyWorld): void {
    const s = this.store;
    s.buildings.restore(w.buildings, s.seed);
    s.mutations.clear();
    for (const m of w.mutations) s.mutations.set(m.id, m);
    s.stations.restore(w.technology);
    s.weather.time = w.weatherTime;
    s.survival.state.elapsed = w.elapsed;
    s.revision++;
  }
  dispose(): void {
    this.store.dispose();
  }
}
