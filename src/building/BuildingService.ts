import { itemRegistry } from "../items/ItemRegistry";
import {
  buildingRegistry,
  type BuildingType,
  type Vec3,
} from "./BuildingRegistry";
import {
  cloneBuilding,
  type BuildingPlacement,
  type BuildingState,
  type PlacedBuilding,
  type PlacementResult,
} from "./BuildingTypes";
import { BuildingSpatialIndex } from "./BuildingSpatialIndex";
import { snapMatches, normalizeYaw } from "./BuildingSnapping";
import { supportedStructures } from "./StructureGraph";
import {
  InventoryService,
  emptyInventory,
  copyInventory,
  addToDraft,
  CURSOR_SLOT,
  type InventoryState,
} from "../inventory/InventoryService";
import { readItem } from "../items/ItemInstance";
import {
  transferDraft,
  quickTransferDraft,
} from "../inventory/InventoryTransfers";
import { profiler } from "../profiling/PerformanceProfiler";
export class BuildingService {
  freeBuild = false;
  vehiclePlacement?: { validate(p: BuildingPlacement): PlacementResult; commit(p: PlacedBuilding): void };
  private records = new Map<string, PlacedBuilding>();
  private nextId = 1;
  private supported = new Set<string>();
  readonly spatial = new BuildingSpatialIndex();
  seed = "";
  revision = 0;
  onChange: () => void = () => {};
  onRemoved: (pieces: PlacedBuilding[]) => void = () => {};
  onPlaced: (piece: PlacedBuilding) => void = () => {};
  containerLocked: (id: string, slot: number) => boolean = () => false;
  containerAccepts: (id: string, slot: number, item: string) => boolean = () =>
    true;
  canEdit: () => boolean = () => true;
  constructor(public inventory: InventoryService) {}
  get pieces(): ReadonlyMap<string, PlacedBuilding> {
    return this.records;
  }
  get(id: string): PlacedBuilding | undefined {
    return this.records.get(id);
  }
  isSupported(id: string): boolean {
    return this.supported.has(id);
  }
  nearby(x: number, z: number, radius: number): PlacedBuilding[] {
    return this.spatial
      .query(x, z, radius)
      .map((id) => this.records.get(id)!)
      .filter(Boolean);
  }
  reserveIdentifiers(ids: Iterable<string>): void {
    for (const id of ids) {
      if (!id.startsWith(`b1:${encodeURIComponent(this.seed)}:`)) continue;
      const sequence = Number(id.slice(id.lastIndexOf(":") + 1));
      if (Number.isSafeInteger(sequence) && sequence > 0 && sequence < Number.MAX_SAFE_INTEGER) this.nextId = Math.max(this.nextId, sequence + 1);
    }
  }
  snapshot(): BuildingState {
    return {
      nextId: this.nextId,
      pieces: [...this.records.values()].map(cloneBuilding),
    };
  }
  available(itemId: string): number {
    let n = 0;
    for (let i = 0; i < 36; i++)
      if (!this.inventory.isLocked(i)) {
        const a = this.inventory.get(i);
        if (a?.itemId === itemId) n += a.quantity;
      }
    return n;
  }
  costs(type: BuildingType): {
    itemId: string;
    quantity: number;
  }[] {
    const d = buildingRegistry.get(type)!;
    if (this.freeBuild) return [];
    return d.itemId ? [{ itemId: d.itemId, quantity: 1 }] : d.costs;
  }
  checkCost(type: BuildingType): PlacementResult {
    for (const c of this.costs(type))
      if (this.available(c.itemId) < c.quantity)
        return {
          ok: false,
          error: `Need ${c.quantity} ${c.itemId}; ${this.available(c.itemId)} available (unreserved).`,
        };
    return { ok: true };
  }
  validateSupport(p: BuildingPlacement): PlacementResult {
    const d = buildingRegistry.get(p.type);
    if (
      p.foundationDepth !== undefined &&
      (!d?.foundation ||
        !Number.isFinite(p.foundationDepth) ||
        p.foundationDepth < 0.9 ||
        p.foundationDepth > 3.9)
    )
      return { ok: false, error: "Invalid foundation support depth." };
    if (
      !d ||
      !p.position.every(Number.isFinite) ||
      p.position.some((v) => Math.abs(v) > 1e8) ||
      !Number.isFinite(p.yaw)
    )
      return { ok: false, error: "Invalid building transform." };
    if (p.snap) {
      const parent = this.records.get(p.snap.parentId);
      if (
        !parent ||
        !this.supported.has(parent.id) ||
        !snapMatches(p, parent) ||
        !p.supportIds.includes(parent.id)
      )
        return { ok: false, error: "The snap support is no longer valid." };
    }
    if (p.grounded && d.terrain) return { ok: true };
    if (
      !p.supportIds.length ||
      p.supportIds.some((id) => !this.supported.has(id))
    )
      return {
        ok: false,
        error: "Requires a supported snap point or level surface.",
      };
    if (!p.snap && !d.itemId)
      return {
        ok: false,
        error: "This piece must snap to a compatible support.",
      };
    return { ok: true };
  }
  place(
    candidate: BuildingPlacement,
    validate: () => PlacementResult,
  ): PlacementResult & {
    id?: string;
  } {
    if (!this.canEdit())
      return {
        ok: false,
        error: "Save unavailable. Retry Save progress now before building.",
      };
    const support = this.validateSupport(candidate);
    if (!support.ok) return support;
    for (const existing of this.nearby(
      candidate.position[0],
      candidate.position[2],
      4,
    ))
      if (
        existing.type === candidate.type &&
        existing.position.every(
          (v, i) => Math.abs(v - candidate.position[i]) < 0.025,
        ) &&
        Math.abs(Math.sin(existing.yaw - candidate.yaw)) < 0.001
      )
        return { ok: false, error: "A piece is already placed here." };
    if (buildingRegistry.get(candidate.type)?.vehicle) {
      if (!this.vehiclePlacement) return { ok: false, error: "Vehicle system unavailable." };
      const vehicle = this.vehiclePlacement.validate(candidate);
      if (!vehicle.ok) return vehicle;
    }
    const checked = validate();
    if (!checked.ok) return checked;
    const cost = this.checkCost(candidate.type);
    if (!cost.ok) return cost;
    const draft = this.inventory.snapshot();
    let vehicleHealth: number | undefined;
    for (const c of this.costs(candidate.type)) {
      let need = c.quantity;
      for (let i = 0; i < 36 && need; i++) {
        const a = draft.slots[i];
        if (this.inventory.isLocked(i) || a?.itemId !== c.itemId) continue;
        if (buildingRegistry.get(candidate.type)?.vehicle === a.itemId && typeof a.metadata?.vehicleHealth === "number")
          vehicleHealth = a.metadata.vehicleHealth;
        const n = Math.min(need, a.quantity);
        a.quantity -= n;
        need -= n;
        if (!a.quantity) draft.slots[i] = null;
      }
      if (need) return { ok: false, error: "Ingredients changed. Try again." };
    }
    const definition = buildingRegistry.get(candidate.type)!,
      id = `b1:${encodeURIComponent(this.seed)}:${this.nextId++}`;
    const record: PlacedBuilding = {
      ...structuredClone(candidate),
      yaw: normalizeYaw(candidate.yaw),
      supportIds: [...new Set(candidate.supportIds)],
      id,
      health: definition.health,
      doorOpen: false,
      lit: false,
      ...(this.freeBuild ? { testBuilt: true } : {}),
      ...(definition.containerSlots ? { container: emptyInventory() } : {}),
    };
    if (definition.vehicle && vehicleHealth !== undefined && Number.isFinite(vehicleHealth))
      record.health = Math.max(0.01, Math.min(definition.health, vehicleHealth));
    this.inventory.restore(draft);
    if (definition.vehicle) {
      this.vehiclePlacement!.commit(record);
      this.changed();
      return { ok: true, id };
    }
    this.records.set(id, record);
    this.spatial.add(record);
    this.onPlaced(record);
    this.changed();
    return { ok: true, id };
  }
  toggle(
    id: string,
    validate: () => PlacementResult = () => ({ ok: true }),
  ): PlacementResult {
    const p = this.records.get(id);
    if (!this.canEdit() || !p)
      return { ok: false, error: "Structure unavailable." };
    if (
      p.type !== "door" &&
      p.type !== "campfire" &&
      !buildingRegistry.get(p.type)?.hinge
    )
      return { ok: false, error: "This structure cannot be toggled." };
    const result = validate();
    if (!result.ok) return result;
    if (p.type === "door" || buildingRegistry.get(p.type)?.hinge)
      p.doorOpen = !p.doorOpen;
    else return { ok: false, error: "Manage fuel from the campfire panel." };
    this.changed(false);
    return { ok: true };
  }
  demolitionPreview(id: string): PlacementResult & {
    affected: PlacedBuilding[];
    refund: {
      itemId: string;
      quantity: number;
    }[];
  } {
    const selected = this.records.get(id),
      refund =
        selected && !selected.testBuilt
          ? buildingRegistry
              .get(selected.type)!
              .refund.map((c) => ({
                ...c,
                quantity: Math.floor(c.quantity / 2),
              }))
              .filter((c) => c.quantity)
          : [];
    if (!selected)
      return {
        ok: false,
        error: "Aim at a placed structure.",
        affected: [],
        refund,
      };
    const excluded = new Set([id]),
      after = supportedStructures(this.records, excluded),
      descendants = new Set([id]),
      queue = [id];
    const children = new Map<string, string[]>();
    for (const p of this.records.values())
      for (const parent of p.supportIds) {
        const list = children.get(parent) ?? [];
        list.push(p.id);
        children.set(parent, list);
      }
    for (let i = 0; i < queue.length; i++)
      for (const child of children.get(queue[i]) ?? [])
        if (!descendants.has(child)) {
          descendants.add(child);
          queue.push(child);
        }
    const affected = [...descendants]
      .filter((key) => key === id || !after.has(key))
      .map((key) => this.records.get(key)!)
      .filter(Boolean);
    if (affected.some((p) => p.container?.slots.some(Boolean)))
      return {
        ok: false,
        error:
          "Empty every affected storage box first. Its contents will never be deleted.",
        affected,
        refund,
      };
    const draft = this.inventory.snapshot();
    for (const c of refund)
      if (
        addToDraft(
          draft,
          c.itemId,
          c.quantity,
          undefined,
          this.inventory.isLocked,
        )
      )
        return {
          ok: false,
          error: "Not enough pack space for the full demolition refund.",
          affected,
          refund,
        };
    return { ok: true, affected, refund };
  }
  demolish(
    id: string,
    confirmed: boolean,
  ): PlacementResult & {
    removed?: number;
  } {
    if (!confirmed || !this.canEdit())
      return {
        ok: false,
        error: "Confirm demolition first; saved progress must be available.",
      };
    const plan = this.demolitionPreview(id);
    if (!plan.ok) return plan;
    const draft = this.inventory.snapshot();
    for (const c of plan.refund)
      if (
        addToDraft(
          draft,
          c.itemId,
          c.quantity,
          undefined,
          this.inventory.isLocked,
        )
      )
        return { ok: false, error: "Refund no longer fits." };
    this.inventory.restore(draft);
    for (const p of plan.affected) {
      this.records.delete(p.id);
      this.spatial.remove(p);
    }
    this.changed();
    this.onRemoved(plan.affected.map(cloneBuilding));
    return { ok: true, removed: plan.affected.length };
  }
  /** Combat destruction has no material refund. Contents become recoverable bags before supports collapse. */
  damage(id: string, amount: number): boolean {
    const selected = this.records.get(id);
    if (
      !this.canEdit() ||
      !selected ||
      selected.type === "loot-bag" ||
      !Number.isFinite(amount) ||
      amount <= 0
    )
      return false;
    selected.health = Math.max(0, selected.health - amount);
    if (selected.health > 0) {
      this.onChange();
      return true;
    }
    const after = supportedStructures(this.records, new Set([id]));
    const affected = [...this.records.values()].filter(
      (p) => p.id === id || (this.supported.has(p.id) && !after.has(p.id)),
    );
    for (const p of affected) {
      this.records.delete(p.id);
      this.spatial.remove(p);
    }
    for (const p of affected)
      if (p.container?.slots.some(Boolean))
        this.createLoot(p.position, p.container);
    this.changed();
    this.onRemoved(affected.map(cloneBuilding));
    return true;
  }
  transfer(
    containerId: string,
    from: "player" | "container",
    source: number,
    to: "player" | "container",
    destination: number,
    quantity?: number,
    uid?: string,
  ): PlacementResult {
    return this.containerTransaction(containerId, (player, box) => {
      if (
        (from === "container" &&
          (source < 0 || source >= this.containerSize(containerId))) ||
        (to === "container" &&
          (destination < 0 ||
            destination >= this.containerSize(containerId))) ||
        (from === "player" && this.inventory.isLocked(source)) ||
        (to === "player" && this.inventory.isLocked(destination))
      )
        return false;
      if (
        (from === "container" && this.containerLocked(containerId, source)) ||
        (to === "container" && this.containerLocked(containerId, destination))
      )
        return false;
      return transferDraft(
        from === "player" ? player : box,
        source,
        to === "player" ? player : box,
        destination,
        player,
        quantity,
        uid,
      );
    });
  }
  quickTransfer(
    containerId: string,
    from: "player" | "container",
    source: number,
    uid?: string,
  ): PlacementResult {
    return this.containerTransaction(containerId, (player, box) => {
      if (
        (from === "container" &&
          (source < 0 || source >= this.containerSize(containerId))) ||
        (from === "player" &&
          (source < 0 || source > 39 || this.inventory.isLocked(source)))
      )
        return false;
      if (from === "container" && this.containerLocked(containerId, source))
        return false;
      return from === "player"
        ? quickTransferDraft(
            player,
            source,
            box,
            Array.from(
              { length: this.containerSize(containerId) },
              (_, i) => i,
            ).filter((i) =>
              this.containerAccepts(
                containerId,
                i,
                player.slots[source]?.itemId ?? "",
              ),
            ),
            player,
            (i) => this.containerLocked(containerId, i),
            uid,
          )
        : quickTransferDraft(
            box,
            source,
            player,
            Array.from({ length: 36 }, (_, i) => i),
            player,
            this.inventory.isLocked,
            uid,
          );
    });
  }
  private containerTransaction(
    id: string,
    operation: (player: InventoryState, box: InventoryState) => boolean,
  ): PlacementResult {
    const p = this.records.get(id);
    if (!this.canEdit() || !p?.container)
      return { ok: false, error: "Container unavailable." };
    const player = this.inventory.snapshot(),
      box = copyInventory(p.container);
    if (!operation(player, box))
      return {
        ok: false,
        error: "No room, reserved slot or stale item. Nothing was changed.",
      };
    for (let i = 0; i < this.containerSize(id); i++) {
      const a = box.slots[i],
        old = p.container.slots[i];
      if (
        a &&
        (!old || a.uid !== old.uid || a.quantity > old.quantity) &&
        (Boolean(p.arrowPickup) || !this.containerAccepts(id, i, a.itemId))
      )
        return {
          ok: false,
          error: "That station slot does not accept this item.",
        };
    }
    const seen = new Set<string>();
    for (const a of [...player.slots, ...box.slots])
      if (a && !readItem(a, seen))
        return { ok: false, error: "Invalid transfer; nothing changed." };
    for (let i = 37; i < 40; i++)
      if (
        player.slots[i] &&
        itemRegistry.get(player.slots[i]!.itemId)?.armor?.slot !==
          ["head", "chest", "legs"][i - 37]
      )
        return { ok: false, error: "That item does not fit the armor slot." };
    box.nextId = player.nextId;
    this.inventory.restore(player);
    p.container = box;
    if (!this.removeEmptyLootBag(id)) this.changed(false);
    return { ok: true };
  }
  /** A held last stack must still be returnable if the pack has no free space. */
  removeEmptyLootBag(id: string): boolean {
    const p = this.records.get(id);
    if (
      !this.canEdit() ||
      p?.type !== "loot-bag" ||
      p.container?.slots.some(Boolean) ||
      (this.inventory.get(CURSOR_SLOT) && !p.arrowPickup)
    )
      return false;
    this.records.delete(id);
    this.spatial.remove(p);
    this.supported.delete(id);
    this.changed(false);
    this.onRemoved([cloneBuilding(p)]);
    return true;
  }
  restore(raw: unknown, seed: string): void {
    this.seed = seed;
    this.records.clear();
    this.spatial.clear();
    this.nextId = 1;
    if (
      raw &&
      typeof raw === "object" &&
      Array.isArray((raw as BuildingState).pieces)
    ) {
      const state = raw as BuildingState,
        seen = new Set(this.inventory.slots.filter(Boolean).map((a) => a!.uid));
      let nextItem = this.inventory.snapshot().nextId;
      for (const v of state.pieces) {
        const d = v && buildingRegistry.get(v.type);
        if (
          !d ||
          typeof v.id !== "string" ||
          !v.id.startsWith(`b1:${encodeURIComponent(seed)}:`) ||
          this.records.has(v.id) ||
          !Array.isArray(v.position) ||
          v.position.length !== 3 ||
          !v.position.every((n) => Number.isFinite(n) && Math.abs(n) < 1e8) ||
          !Number.isFinite(v.yaw)
        )
          continue;
        const sequence = Number(v.id.slice(v.id.lastIndexOf(":") + 1));
        if (!Number.isSafeInteger(sequence) || sequence < 1) continue;
        this.nextId = Math.max(this.nextId, sequence + 1);
        const p: PlacedBuilding = {
          id: v.id,
          type: d.id,
          position: [...v.position],
          yaw: normalizeYaw(v.yaw),
          health: Math.max(
            1,
            Math.min(d.health, Number.isFinite(v.health) ? v.health : d.health),
          ),
          grounded: d.terrain && v.grounded === true,
          ...(d.foundation &&
          typeof v.foundationDepth === "number" &&
          Number.isFinite(v.foundationDepth) &&
          v.foundationDepth >= 0.9 &&
          v.foundationDepth <= 3.9
            ? { foundationDepth: Math.ceil(v.foundationDepth * 10) / 10 }
            : {}),
          supportIds: Array.isArray(v.supportIds)
            ? [...new Set(v.supportIds.filter((id) => typeof id === "string"))]
            : [],
          doorOpen: v.doorOpen === true,
          lit: v.lit === true,
          ...(v.testBuilt === true ? { testBuilt: true } : {}),
        };
        if (
          v.snap &&
          typeof v.snap.parentId === "string" &&
          typeof v.snap.parentSocket === "string" &&
          typeof v.snap.childSocket === "string"
        )
          p.snap = { ...v.snap };
        if (d.containerSlots) {
          p.container = emptyInventory();
          p.container.nextId =
            Number.isSafeInteger(v.container?.nextId) && v.container!.nextId > 0
              ? v.container!.nextId
              : 1;
          for (let i = 0; i < d.containerSlots; i++) {
            const a = readItem(v.container?.slots?.[i], seen);
            p.container.slots[i] = a;
            if (a) nextItem = Math.max(nextItem, Number(a.uid.slice(1)) + 1);
          }
        }
        if (
          p.type === "loot-bag" &&
          v.arrowPickup &&
          ["wooden-arrow", "stone-arrow"].includes(v.arrowPickup.itemId) &&
          Array.isArray(v.arrowPickup.direction) &&
          v.arrowPickup.direction.length === 3 &&
          v.arrowPickup.direction.every(Number.isFinite)
        ) {
          const length = Math.hypot(...v.arrowPickup.direction);
          if (length > 1e-8)
            p.arrowPickup = {
              itemId: v.arrowPickup.itemId,
              direction: v.arrowPickup.direction.map((n) => n / length) as Vec3,
            };
        }
        if (
          p.type === "loot-bag" &&
          !p.container?.slots.some(Boolean) &&
          (!p.arrowPickup || v.container !== undefined) &&
          !this.inventory.get(CURSOR_SLOT)
        )
          continue;
        this.records.set(p.id, p);
        this.spatial.add(p);
      }
      if (Number.isSafeInteger(state.nextId) && state.nextId >= this.nextId)
        this.nextId = state.nextId;
      if (nextItem > this.inventory.snapshot().nextId) {
        const inventory = this.inventory.snapshot();
        inventory.nextId = nextItem;
        this.inventory.restore(inventory);
      }
    }
    this.supported = supportedStructures(this.records);
    this.revision++;
  }
  containerSize(id: string): number {
    return (
      buildingRegistry.get(this.records.get(id)?.type ?? "")?.containerSlots ??
      0
    );
  }
  touch(graph = true): void {
    this.changed(graph);
  }
  createLoot(
    position: [number, number, number],
    inventory: InventoryState,
  ): string {
    const id = `b1:${encodeURIComponent(this.seed)}:${this.nextId++}`;
    const p: PlacedBuilding = {
      id,
      type: "loot-bag",
      position: [...position],
      yaw: 0,
      grounded: true,
      supportIds: [],
      health: 100,
      doorOpen: false,
      lit: false,
      container: copyInventory(inventory),
    };
    p.container!.recovery = {};
    this.records.set(id, p);
    this.spatial.add(p);
    return id;
  }
  /** Uses the shared item allocator so recovered ammunition cannot duplicate item IDs. */
  createItemLoot(
    position: Vec3,
    item: string,
    quantity = 1,
    direction?: Vec3,
  ): string {
    const player = this.inventory.snapshot(),
      box = emptyInventory();
    box.nextId = player.nextId;
    if (addToDraft(box, item, quantity) !== 0)
      throw new Error("Item loot exceeds capacity");
    player.nextId = box.nextId;
    this.inventory.restore(player);
    const id = this.createLoot(position, box);
    if (direction && (item === "wooden-arrow" || item === "stone-arrow")) {
      const length = Math.hypot(...direction);
      if (Number.isFinite(length) && length > 1e-8)
        this.records.get(id)!.arrowPickup = {
          itemId: item,
          direction: direction.map((n) => n / length) as Vec3,
        };
    }
    this.changed(false);
    return id;
  }
  /** Caller checkpoints its stable dungeon token together with this container and item allocator. */
  createDungeonCrate(position: Vec3, loot: Record<string, number>): string {
    const player = this.inventory.snapshot(),
      box = emptyInventory();
    box.nextId = player.nextId;
    for (const [item, quantity] of Object.entries(loot))
      if (addToDraft(box, item, quantity) !== 0)
        throw new Error("Dungeon loot exceeds capacity");
    player.nextId = box.nextId;
    this.inventory.restore(player);
    const id = this.createLoot(position, box),
      piece = this.records.get(id)!;
    piece.type = "storage-box";
    piece.health = 150;
    this.supported.add(id);
    return id;
  }
  private changed(graph = true): void {
    if (graph) {
      const start = performance.now();
      this.supported = supportedStructures(this.records);
      profiler.setCounter("buildings.integrityMs", performance.now() - start);
    }
    this.revision++;
    this.onChange();
  }
}
