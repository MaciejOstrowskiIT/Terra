import { VehicleStore } from "../src/vehicles/VehicleStore";
import RAPIER from "@dimforge/rapier3d-compat";
import { ProgressionService } from "../src/progression/ProgressionService";
import {
  deriveAttributes,
  applyAttributes,
} from "../src/progression/CharacterAttributes";
import { resourceXP, craftXP } from "../src/progression/ProgressionGameplay";
import {
  InventoryService,
  addToDraft,
  readInventory,
  type OperationResult,
} from "../src/inventory/InventoryService";
import { CraftingService } from "../src/crafting/CraftingService";
import { SurvivalService } from "../src/survival/SurvivalService";
import { BuildingService } from "../src/building/BuildingService";
import {
  BuildingPhysics,
  terrainPlacementCheck,
} from "../src/building/BuildingPhysics";
import { buildingRegistry, type Vec3 } from "../src/building/BuildingRegistry";
import { worldPoint } from "../src/building/BuildingSnapping";
import { StationService } from "../src/crafting/StationService";
import { EnvironmentSampler } from "../src/survival/Environment";
import { WeatherSimulation } from "../src/weather/WeatherSimulation";
import { WildlifeService } from "../src/wildlife/WildlifeService";
import { FishingService } from "../src/fishing/FishingService";
import { castFishing } from "../src/fishing/FishingTrajectory";
import { applyResourceHit } from "../src/resources/HarvestingRules";
import { resourceId, isHarvestable } from "../src/resources/ResourceIdentity";
import { effectiveItem } from "../src/crafting/EquipmentStats";
import { weaponRegistry } from "../src/combat/WeaponRegistry";
import { generationMetadata } from "../src/world/GenerationMetadata";
import { PLAYER_QUERY } from "../src/physics/PhysicsWorld";
import type { ResourceMutation } from "../src/persistence/WorldMutationStore";
import type { GameCommand } from "../src/network/Protocol";
import type {
  PlayerGameplay,
  NearbyWorld,
  WorldFeedback,
} from "../src/network/GameplayState";
import type { Simulation, ServerPlayer } from "./Simulation";
import { ServerWildlife } from "./ServerWildlife";
import { ServerCombat } from "./ServerCombat";
interface DomainPlayer {
  freeBuild: boolean;
  progression: ProgressionService;
  attributeKey: string;
  attributes?: ReturnType<typeof deriveAttributes>;
  inventory: InventoryService;
  crafting: CraftingService;
  survival: SurvivalService;
  environment: EnvironmentSampler;
  selectedSlot: number;
  actionSeq: number;
  receipts: NonNullable<PlayerGameplay["receipts"]>;
  water: { castSequence: number; catches: number };
  fishing: FishingService;
  reel: boolean;
  nextAttack: number;
  bobber: Vec3 | null;
}
const fail = (error: string): OperationResult => ({ ok: false, error });
const result = (ok: boolean): OperationResult =>
  ok ? { ok: true } : fail("Action unavailable");
export class AuthorityDomain {
  readonly feedback: WorldFeedback[] = [];
  emit(feedback: WorldFeedback): void {
    if (this.feedback.length < 128) this.feedback.push(feedback);
  }
  readonly players = new Map<string, DomainPlayer>();
  readonly mutations = new Map<string, ResourceMutation>();
  readonly vehicles = new VehicleStore();
  readonly worldInventory = new InventoryService();
  readonly buildings = new BuildingService(this.worldInventory);
  readonly worldCrafting = new CraftingService(
    this.worldInventory,
    () => this.sim.elapsed * 1000,
  );
  readonly clock = new SurvivalService(
    this.worldInventory,
    this.buildings,
    this.worldCrafting,
  );
  readonly weather = new WeatherSimulation();
  readonly context;
  readonly stations: StationService;
  readonly wildlife: WildlifeService;
  readonly buildingPhysics: BuildingPhysics;
  readonly animals: ServerWildlife;
  readonly combat: ServerCombat;
  nextItemId = 1;
  economyRevision = 0;
  constructor(readonly sim: Simulation) {
    this.context = {
      inventory: this.worldInventory,
      buildings: this.buildings,
      survival: this.clock,
      crafting: this.worldCrafting,
      ready: true,
      lastError: "",
      selectedSlot: 0,
      characterId: "",
      resolveProgression: (id: string) => this.resolveProgression(id),
      generation: generationMetadata(sim.config.world),
    };
    this.stations = new StationService(this.context);
    this.wildlife = new WildlifeService(this.context);
    this.buildingPhysics = new BuildingPhysics(sim.physics, this.buildings);
    this.buildings.restore(null, sim.config.WORLD_SEED);
    this.vehicles.restore(undefined, sim.config.WORLD_SEED);
    this.buildings.vehiclePlacement = { validate: p => sim.vehicles.validatePlacement(p), commit: p => this.vehicles.create(p) };
    this.clock.restore(null, sim.config.WORLD_SEED);
    this.clock.needsEnabled = false;
    this.weather.restore(null, sim.config.WORLD_SEED, sim.generator.version);
    this.weather.bindClimate((x, z) => {
      const s = sim.generator.surface(x, z),
        c = sim.generator.biomes.sample(x, z, s.height, s.slope);
      return {
        temperature: (c.temperature ?? 0.5) * 48 - 8,
        moisture: c.moisture ?? 0.5,
      };
    });
    this.buildings.onChange = () => {
      this.economyRevision++;
    };
    this.buildings.onPlaced = (b) =>
      !b.testBuilt &&
      this.resolveProgression(this.context.characterId)?.built(
        b.position,
        b.id,
        this.sim.elapsed,
      );
    this.clock.onCooked = (source, amount, owner) => {
      if (owner)
        this.resolveProgression(owner)?.award(
          "cooking",
          Math.min(300, amount * 15),
          source,
          this.sim.elapsed,
        );
    };
    this.clock.onChange = (critical) => {
      if (critical) this.economyRevision++;
    };
    this.wildlife.restore(null, sim.config.WORLD_SEED);
    this.animals = new ServerWildlife(this);
    this.combat = new ServerCombat(this);
    this.attack = (actor, target) => this.combat.attack(actor, target);
  }
  attach(id: string, saved?: Partial<PlayerGameplay>): DomainPlayer {
    const inventory = new InventoryService();
    inventory.restore(readInventory(saved?.inventory));
    const crafting = new CraftingService(
      inventory,
      () => this.sim.elapsed * 1000,
    );
    const survival = new SurvivalService(inventory, this.buildings, crafting);
    survival.restore(saved?.survival, this.sim.config.WORLD_SEED);
    survival.generationVersion = this.sim.generator.version;
    survival.state.realElapsed = this.sim.elapsed;
    survival.state.elapsed = this.clock.state.elapsed;
    const water = saved?.water ?? { castSequence: 0, catches: 0 };
    const p: DomainPlayer = {
      freeBuild: false,
      progression: new ProgressionService(),
      attributeKey: "",
      inventory,
      crafting,
      survival,
      environment: new EnvironmentSampler(this.buildings),
      selectedSlot: saved?.selectedSlot ?? 0,
      actionSeq: saved?.actionSeq ?? 0,
      receipts: saved?.receipts?.slice(-64) ?? [],
      water,
      fishing: new FishingService(
        inventory,
        () => water,
        () => `${this.sim.config.WORLD_SEED}:player:${id}`,
      ),
      reel: false,
      nextAttack: Number.isFinite(saved?.nextAttack)
        ? Math.max(
            this.sim.elapsed,
            Math.min(this.sim.elapsed + 60, saved!.nextAttack!),
          )
        : 0,
      bobber: null,
    };
    p.environment.water = this.sim.water;
    this.players.set(id, p);
    p.progression.restore(saved?.progression);
    this.refreshAttributes(p);
    // Restore again after derived maxima are known; older saves retain their existing health.
    survival.restore(saved?.survival, this.sim.config.WORLD_SEED);
    survival.state.realElapsed = this.sim.elapsed;
    survival.characterId = id;
    survival.onForaged = (source) =>
      p.progression.award("foraging", 15, source, this.sim.elapsed);
    p.progression.onChange = () => {
      this.refreshAttributes(p);
      this.economyRevision++;
    };
    p.fishing.onCatch = (sequence) =>
      p.progression.award("fishing", 45, `cast:${sequence}`, this.sim.elapsed);
    crafting.speed = () => survival.stats.craftingMultiplier;
    crafting.owner = () => id;
    crafting.onCommitted = (job, recipe) =>
      craftXP(p.progression, job, recipe, "hand", this.sim.elapsed);
    crafting.restore(saved?.crafting);
    crafting.requirement = (r) => this.stations.recipeLock(r);
    inventory.onChange = () => {
      this.economyRevision++;
    };
    crafting.onChange = () => {
      this.economyRevision++;
    };
    survival.onChange = (critical) => {
      this.refreshAttributes(p);
      if (critical) this.economyRevision++;
    };
    this.nextItemId = Math.max(this.nextItemId, inventory.snapshot().nextId);
    return p;
  }
  snapshotPlayer(id: string): PlayerGameplay {
    const p = this.players.get(id)!;
    return {
      progression: p.progression.snapshot(),
      inventory: p.inventory.snapshot(),
      crafting: p.crafting.snapshot(),
      survival: p.survival.snapshot(),
      selectedSlot: p.selectedSlot,
      actionSeq: p.actionSeq,
      nextAttack: p.nextAttack,
      receipts: p.receipts.map((r) => ({ ...r, result: { ...r.result } })),
      water: { ...p.water },
      environment: {
        temperature: p.survival.ambient,
        sheltered: p.survival.sheltered,
        heat: p.survival.heat,
        useRemaining: p.survival.useRemaining,
      },
    };
  }
  snapshotWorld() {
    return {
      elapsed: this.sim.elapsed,
      nextItemId: this.nextItemId,
      buildings: this.buildings.snapshot(),
      vehicles: this.vehicles.snapshot(),
      survival: this.clock.snapshot(),
      weather: this.weather.snapshot(),
      technology: this.stations.snapshot(),
      wildlife: this.wildlife.snapshot(),
      mutations: [...this.mutations.values()],
    };
  }
  restoreWorld(raw: unknown): void {
    const s = raw as
      Partial<ReturnType<AuthorityDomain["snapshotWorld"]>> | undefined;
    this.nextItemId = s?.nextItemId ?? 1;
    this.buildings.restore(s?.buildings, this.sim.config.WORLD_SEED);
    this.vehicles.restore(s?.vehicles, this.sim.config.WORLD_SEED);
    this.buildings.reserveIdentifiers(this.vehicles.records.keys());
    this.clock.restore(s?.survival, this.sim.config.WORLD_SEED);
    // World time/fires have no survival character; restore() enables needs.
    // Repair older server saves whose dummy clock died while nobody was online.
    this.clock.needsEnabled = false;
    this.clock.stats.reset();
    this.clock.effects.restore([]);
    this.clock.state.dead = false;
    this.clock.state.deathPosition = null;
    this.clock.state.deathReason = "";
    this.clock.state.corpseId = null;
    this.stations.restore(s?.technology);
    this.wildlife.restore(s?.wildlife, this.sim.config.WORLD_SEED);
    this.weather.restore(
      s?.weather,
      this.sim.config.WORLD_SEED,
      this.sim.generator.version,
      this.sim.elapsed,
    );
    this.weather.bindClimate((x, z) => {
      const s = this.sim.generator.surface(x, z),
        c = this.sim.generator.biomes.sample(x, z, s.height, s.slope);
      return {
        temperature: (c.temperature ?? 0.5) * 48 - 8,
        moisture: c.moisture ?? 0.5,
      };
    });
    this.mutations.clear();
    for (const m of s?.mutations ?? []) this.mutations.set(m.id, m);
    this.reconcileBuildings();
  }
  withPlayer<T>(id: string, fn: (p: DomainPlayer) => T): T {
    const p = this.players.get(id)!;
    const inv = p.inventory.snapshot();
    if (inv.nextId < this.nextItemId) {
      inv.nextId = this.nextItemId;
      p.inventory.restore(inv);
    }
    Object.assign(this.context, {
      inventory: p.inventory,
      survival: p.survival,
      crafting: p.crafting,
      selectedSlot: p.selectedSlot,
      characterId: id,
    });
    this.buildings.inventory = p.inventory;
    this.buildings.freeBuild =
      p.freeBuild && this.sim.config.TEST_TOOLS_ENABLED;
    try {
      return fn(p);
    } finally {
      this.refreshAttributes(p);
      this.nextItemId = Math.max(
        this.nextItemId,
        p.inventory.snapshot().nextId,
      );
      this.buildings.inventory = this.worldInventory;
      this.buildings.freeBuild = false;
      Object.assign(this.context, {
        inventory: this.worldInventory,
        survival: this.clock,
        crafting: this.worldCrafting,
        selectedSlot: 0,
        characterId: "",
      });
    }
  }
  refreshAttributes(p: DomainPlayer): void {
    const key = `${p.inventory.revision}:${p.progression.revision}:${p.selectedSlot}`;
    if (p.attributeKey === key) return;
    p.attributeKey = key;
    p.attributes = deriveAttributes(p.progression, p.inventory, p.selectedSlot);
    applyAttributes(p.survival.stats, p.attributes);
  }
  /** Station jobs retain their owner across logout. Update the offline JSONB draft atomically with the world job. */
  resolveProgression(id: string): ProgressionService | undefined {
    const online = this.players.get(id);
    if (online) return online.progression;
    const saved = this.sim.saved.get(id) as
      { gameplay?: PlayerGameplay } | undefined;
    if (!saved?.gameplay) return;
    const progression = new ProgressionService();
    progression.restore(saved.gameplay.progression);
    progression.onChange = () => {
      saved.gameplay!.progression = progression.snapshot();
      this.economyRevision++;
    };
    return progression;
  }
  position(p: ServerPlayer): Vec3 {
    return [
      p.controller.position.x,
      p.controller.position.y - p.controller.height / 2,
      p.controller.position.z,
    ];
  }
  private near(actor: ServerPlayer, point: Vec3, range = 4): boolean {
    const pos = this.position(actor);
    return (
      Math.hypot(pos[0] - point[0], pos[1] - point[1], pos[2] - point[2]) <=
      range
    );
  }
  viewRay(
    actor: ServerPlayer,
    range: number,
  ): RAPIER.RayColliderIntersection | null {
    const c = actor.controller,
      t = c.position,
      eye = { x: t.x, y: t.y + c.height / 2 - 0.18, z: t.z },
      yaw = actor.input.yaw,
      pitch = actor.input.pitch;
    return this.sim.physics.world.castRayAndGetNormal(
      new RAPIER.Ray(eye, {
        x: -Math.sin(yaw) * Math.cos(pitch),
        y: Math.sin(pitch),
        z: -Math.cos(yaw) * Math.cos(pitch),
      }),
      range,
      true,
      undefined,
      PLAYER_QUERY,
      c.collider,
      c.body,
    );
  }
  private harvest(actor: ServerPlayer, target: string): OperationResult {
    const p = this.players.get(actor.id)!,
      original = effectiveItem(p.inventory.get(30 + p.selectedSlot)),
      tool = !original.damage
        ? original
        : {
            ...original,
            damage: {
              tree:
                original.damage.tree * p.survival.stats.harvestingMultiplier,
              rock:
                original.damage.rock * p.survival.stats.harvestingMultiplier,
              bush:
                original.damage.bush * p.survival.stats.harvestingMultiplier,
            },
          };
    if (this.sim.elapsed < p.nextAttack) return fail("Attack is cooling down");
    const hit = this.viewRay(actor, weaponRegistry.get(tool.id)?.range ?? 2.7);
    for (const [key, chunk] of this.sim.terrain.chunks) {
      const [cx, cz] = key.split(",").map(Number);
      for (let i = 0; i < chunk.details.length; i++) {
        const d = chunk.details[i];
        if (!isHarvestable(d.kind)) continue;
        const id = resourceId(
          this.sim.config.WORLD_SEED,
          d.kind,
          cx,
          cz,
          d.spawnIndex ?? i,
          this.sim.config.world.chunkSize,
          this.sim.generator.version,
        );
        if (id !== target) continue;
        if (d.kind === "bush") {
          const x = cx * this.sim.config.world.chunkSize + d.x,
            z = cz * this.sim.config.world.chunkSize + d.z,
            eyeY =
              actor.controller.position.y + actor.controller.height / 2 - 0.18,
            dx = x - actor.controller.position.x,
            dy = d.y + d.scale * 0.5 - eyeY,
            dz = z - actor.controller.position.z,
            yaw = actor.input.yaw,
            pitch = actor.input.pitch,
            along =
              dx * -Math.sin(yaw) * Math.cos(pitch) +
              dy * Math.sin(pitch) +
              dz * -Math.cos(yaw) * Math.cos(pitch),
            radius = Math.max(0.5, d.scale * 0.8);
          if (
            along < 0 ||
            along > 2.7 ||
            dx * dx + dy * dy + dz * dz - along * along > radius * radius ||
            (hit && hit.timeOfImpact < along - radius)
          )
            return fail("Bush is obstructed or out of reach");
        } else if (
          !hit ||
          this.sim.terrain.collision.resourceForCollider(
            hit.collider.handle,
          ) !== target
        )
          return fail("Resource is obstructed or out of reach");
        const reward = applyResourceHit(
          { id, kind: d.kind, chunkX: cx, chunkZ: cz },
          this.mutations.get(id),
          tool,
        );
        if (!reward) return fail("This tool cannot harvest that resource");
        const item = p.inventory.get(30 + p.selectedSlot);
        const applied = p.inventory.atomic((inv) => {
          if (
            addToDraft(
              inv,
              reward.material,
              reward.reward,
              undefined,
              p.inventory.isLocked,
            )
          )
            return false;
          if (item?.durability !== undefined) {
            const a = inv.slots[30 + p.selectedSlot]!;
            a.durability! -= tool.equipment?.wearPerHit ?? 1;
            if (a.durability! <= 0) inv.slots[30 + p.selectedSlot] = null;
          }
          return true;
        });
        if (!applied.ok) return applied;
        resourceXP(
          p.progression,
          this.mutations.get(id),
          reward.mutation,
          this.sim.elapsed,
        );
        this.mutations.set(id, reward.mutation);
        const c = actor.controller,
          yaw = actor.input.yaw,
          pitch = actor.input.pitch,
          direction: Vec3 = [
            -Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            -Math.cos(yaw) * Math.cos(pitch),
          ],
          along =
            hit?.timeOfImpact ??
            Math.min(
              2.5,
              Math.hypot(
                cx * this.sim.config.world.chunkSize + d.x - c.position.x,
                cz * this.sim.config.world.chunkSize + d.z - c.position.z,
              ),
            );
        this.emit({
          kind: "resource",
          attacker: actor.id,
          mutation: { ...reward.mutation },
          reward: reward.reward,
          material: reward.material,
          damage: reward.damage,
          direction,
          point: [
            c.position.x + direction[0] * along,
            c.position.y + c.height / 2 - 0.18 + direction[1] * along,
            c.position.z + direction[2] * along,
          ],
        });
        p.nextAttack = this.sim.elapsed + (tool.cooldown ?? 0.65);
        if (reward.destroyed) this.sim.terrain.collision.removeResource(id);
        this.economyRevision++;
        return { ok: true };
      }
    }
    return fail("Unknown procedural resource");
  }
  command(
    actor: ServerPlayer,
    command: GameCommand,
    testAuthorized = false,
  ): OperationResult {
    const player = this.players.get(actor.id);
    if (player && (!testAuthorized || !this.sim.config.TEST_TOOLS_ENABLED))
      player.freeBuild = false;
    return this.withPlayer(actor.id, (p) => {
      if (p.survival.dead && command.type !== "respawn")
        return fail("Respawn first");
      if (
        "target" in command &&
        typeof command.target === "string" &&
        !["harvest", "attack", "carcass"].includes(command.type)
      ) {
        const b = this.buildings.get(command.target);
        if (!b || !this.near(actor, b.position))
          return fail("Structure is out of reach");
      }
      if (actor.controller.mounted && ["attack", "harvest", "build", "toggle", "fish", "carcass"].includes(command.type)) return fail("Exit the vehicle first");
      switch (command.type) {
        case "vehicleEnter": return this.sim.vehicles.enter(actor.id, command.vehicle, actor.controller);
        case "vehicleExit": return this.sim.vehicles.exit(actor.id);
        case "vehiclePickup": return this.sim.vehicles.pickup(actor.id, command.vehicle, actor.controller, p.inventory);
        case "testGrant":
          if (!this.sim.config.TEST_TOOLS_ENABLED || !testAuthorized)
            return fail(
              "Unlock server test tools with the administrator key first",
            );
          if (
            !Number.isSafeInteger(command.quantity) ||
            command.quantity < 1 ||
            command.quantity > 10000
          )
            return fail("Choose 1–10000 items");
          return p.inventory.add(command.item, command.quantity);
        case "testFreeBuild":
          if (!this.sim.config.TEST_TOOLS_ENABLED || !testAuthorized)
            return fail(
              "Unlock server test tools with the administrator key first",
            );
          p.freeBuild = command.enabled;
          return { ok: true };
        case "unlockPerk":
          return p.progression.unlock(command.perk);
        case "harvest":
          return this.harvest(actor, command.target);
        case "select":
          p.selectedSlot = command.slot;
          p.fishing.cancel();
          return { ok: true };
        case "moveItem":
          return p.inventory.move(
            command.from,
            command.to,
            command.quantity,
            command.uid,
          );
        case "quickMove":
          return p.inventory.quickTransfer(command.from, command.uid);
        case "split":
          return p.inventory.split(command.from, command.to, command.quantity);
        case "returnCursor":
          return p.inventory.returnCursor(command.preferred);
        case "drop": {
          const item = p.inventory.get(command.slot);
          if (!item || item.uid !== command.uid) return fail("Item changed");
          const take = p.inventory.drop(
            command.slot,
            command.quantity,
            command.uid,
          );
          if (take.ok) {
            const loot = new InventoryService(),
              snapshot = loot.snapshot();
            snapshot.slots[0] = {
              ...item,
              quantity: command.quantity,
              uid:
                command.quantity === item.quantity
                  ? item.uid
                  : `i${this.nextItemId++}`,
            };
            snapshot.nextId = this.nextItemId;
            loot.restore(snapshot);
            this.buildings.createLoot(this.position(actor), loot.snapshot());
          }
          return take;
        }
        case "craft":
          return p.crafting.enqueue(command.recipe, command.quantity);
        case "cancelCraft":
          return p.crafting.cancel(command.job);
        case "use":
          return result(p.survival.use(command.slot));
        case "build": {
          const def = buildingRegistry.get(command.building);
          if (
            !def ||
            def.id === "loot-bag" ||
            this.buildings.pieces.size >= 5000 ||
            !this.near(actor, command.position, 6)
          )
            return fail("Invalid building or placement range");
          const candidate = {
            type: def.id,
            position: command.position,
            yaw: command.yaw,
            grounded: !command.snap && def.terrain,
            supportIds: command.snap ? [command.snap.parentId] : [],
            snap: command.snap,
          };
          this.vehicles.placementOwner = actor.id;
          return this.buildings.place(candidate, () => {
            if (def.vehicle) {
              const valid = this.sim.vehicles.validatePlacement(candidate);
              if (!valid.ok) return valid;
              return this.buildingPhysics.validate(candidate, actor.controller.collider);
            }
            if (
              this.sim.water.query(
                candidate.position[0],
                candidate.position[1] + 0.1,
                candidate.position[2],
              ).isInside
            )
              return fail("Cannot build underwater");
            if (candidate.grounded || def.foundation) {
              const checked = terrainPlacementCheck(
                candidate,
                def.footprint.map(([x, z]) => {
                  const at = worldPoint(
                      [x, 0, z],
                      candidate.position,
                      candidate.yaw,
                    ),
                    hit = this.sim.physics.ground(
                      at[0],
                      at[2],
                      candidate.position[1] + 20,
                    );
                  return {
                    height: hit
                      ? candidate.position[1] + 20 - hit.timeOfImpact
                      : Infinity,
                    normalY: hit?.normal.y ?? 0,
                  };
                }),
              );
              if (!checked.ok) return checked;
            }
            for (const other of this.sim.players.values()) {
              const checked = this.buildingPhysics.validate(
                candidate,
                other.controller.collider,
              );
              if (!checked.ok) return checked;
            }
            return { ok: true };
          });
        }
        case "toggle": {
          const b = this.buildings.get(command.target)!;
          const climb = buildingRegistry.get(b.type)?.climb;
          if (climb)
            return result(
              actor.controller.ladder.begin({
                id: b.id,
                origin: b.position,
                yaw: b.yaw,
                definition: climb,
              }),
            );
          return this.buildings.toggle(command.target, () => {
            for (const other of this.sim.players.values()) {
              const checked = this.buildingPhysics.validateDoorToggle(
                b,
                other.controller.collider,
              );
              if (!checked.ok) return checked;
            }
            return { ok: true };
          });
        }
        case "demolish":
          return this.buildings.demolish(command.target, true);
        case "transfer": {
          const out = this.buildings.transfer(
            command.target,
            command.from,
            command.source,
            command.to,
            command.destination,
            command.quantity,
            command.uid,
          );
          if (out.ok) this.buildings.removeEmptyLootBag(command.target);
          return out;
        }
        case "quickContainer": {
          const out = this.buildings.quickTransfer(
            command.target,
            command.from,
            command.source,
            command.uid,
          );
          if (out.ok) this.buildings.removeEmptyLootBag(command.target);
          return out;
        }
        case "stationCraft":
          return this.stations.enqueue(
            command.target,
            command.recipe,
            command.quantity,
          );
        case "stationSupply":
          return this.stations.supply(
            command.target,
            command.recipe,
            command.quantity,
          );
        case "stationCancel":
          return this.stations.cancel(command.target, command.job);
        case "upgradeStation":
          return this.stations.upgradeStation(command.target);
        case "improve":
          return this.stations.improve(
            command.target,
            command.slot,
            p.inventory.get(command.slot)?.uid ?? "",
            command.operation === "repair",
          );
        case "fire": {
          p.survival.state.fires = this.clock.state.fires;
          try {
            return result(
              command.operation === "fuel"
                ? p.survival.addFuel(command.target)
                : command.operation === "toggle"
                  ? p.survival.toggleFire(command.target)
                  : command.operation === "take"
                    ? p.survival.takeFireItem(command.target)
                    : p.survival.cook(command.target, command.item ?? ""),
            );
          } finally {
            p.survival.state.fires = {};
          }
        }
        case "respawn": {
          if (!p.survival.dead) return fail("Player is alive");
          const at = this.sim.spawn,
            hit = this.sim.physics.ground(at.x, at.z, 10000);
          if (!hit) return fail("Spawn terrain not ready");
          p.survival.respawn();
          actor.controller.teleport(
            at.x,
            10000 - hit.timeOfImpact + 0.08,
            at.z,
          );
          actor.teleport++;
          return { ok: true };
        }
        case "fish": {
          const item = p.inventory.get(30 + p.selectedSlot);
          if (command.operation === "start")
            return result(!!item && p.fishing.start(item.itemId, item.uid));
          if (command.operation === "cancel") {
            p.fishing.cancel();
            return { ok: true };
          }
          if (command.operation === "reel") {
            p.reel = !!command.held;
            return { ok: true };
          }
          const c = actor.controller,
            pos: Vec3 = [
              c.position.x,
              c.position.y + c.height / 2 - 0.2,
              c.position.z,
            ],
            yaw = actor.input.yaw,
            pitch = actor.input.pitch;
          const cast = castFishing(
            pos,
            [
              -Math.sin(yaw) * Math.cos(pitch),
              Math.sin(pitch),
              -Math.cos(yaw) * Math.cos(pitch),
            ],
            p.fishing.range,
            (x, y, z) => this.sim.water.query(x, y, z),
            (a, b) => {
              const delta = { x: b[0] - a[0], y: b[1] - a[1], z: b[2] - a[2] },
                length = Math.hypot(delta.x, delta.y, delta.z);
              return (
                this.sim.physics.world.castRay(
                  new RAPIER.Ray(
                    { x: a[0], y: a[1], z: a[2] },
                    {
                      x: delta.x / length,
                      y: delta.y / length,
                      z: delta.z / length,
                    },
                  ),
                  length,
                  true,
                  undefined,
                  PLAYER_QUERY,
                  c.collider,
                )?.timeOfImpact ?? Infinity
              );
            },
          );
          if (!cast)
            return fail("Aim at unobstructed water within casting range");
          p.bobber = cast.point;
          return result(
            p.fishing.cast({
              water: cast.water,
              temperature: this.weather.sample(cast.point[0], cast.point[2])
                .temperature,
              hour: this.clock.hour,
              rain: this.weather.sample(cast.point[0], cast.point[2])
                .precipitation,
            }),
          );
        }
        case "attack":
          return this.attack(actor, command.target);
        case "carcass": {
          const r = this.wildlife.records.get(command.target);
          return result(
            !!r &&
              this.near(actor, r.position, 3) &&
              this.wildlife.harvest(r.id, command.carcass),
          );
        }
      }
    });
  }
  attack: (actor: ServerPlayer, target?: string) => OperationResult = () =>
    fail("No target");
  step(dt: number): void {
    this.clock.step(dt, {
      position: [0, 1000, 0],
      temperature: 20,
      heat: 0,
      sheltered: true,
      inWater: false,
      moving: false,
      sprinting: false,
    });
    this.weather.advance(dt);
    this.stations.update();
    this.animals.step(dt);
    this.combat.step(dt);
    for (const [id, actor] of this.sim.players) {
      const p = this.players.get(id);
      if (!p) continue;
      this.withPlayer(id, () => {
        const c = actor.controller;
        p.survival.state.elapsed = this.clock.state.elapsed - dt * 36;
        p.survival.step(
          dt,
          p.environment.sample(
            this.position(actor),
            this.sim.generator,
            p.survival,
            c.horizontalSpeed > 0.1,
            c.sprinting,
            this.weather.sample(c.position.x, c.position.z),
          ),
        );
        p.crafting.update();
        p.fishing.step(dt, !!actor.input.reel);
        if (p.bobber && (!this.near(actor, p.bobber, 45) || c.swimming.active))
          p.fishing.cancel("Fishing cancelled by movement");
        if (p.survival.dead) {
          c.stopMovement();
          c.setEnabled(false);
          p.fishing.cancel();
        }
      });
    }
  }
  reconcileBuildings(): void {
    const pieces = [...this.buildings.pieces.values()].filter((b) =>
      [...this.sim.players.values()].some((p) => this.near(p, b.position, 220)),
    );
    this.buildingPhysics.reconcile(pieces);
    for (const b of pieces)
      if (b.type === "door" || buildingRegistry.get(b.type)?.hinge)
        this.buildingPhysics.animateDoor(b, b.doorOpen ? 1 : 0);
    this.animals.refresh();
  }
  nearby(actor: ServerPlayer): NearbyWorld {
    const p = this.players.get(actor.id)!;
    const pieces = this.buildings.nearby(
      actor.controller.position.x,
      actor.controller.position.z,
      448,
    );
    return {
      buildings: {
        nextId: this.buildings.snapshot().nextId,
        pieces: pieces.map((b) =>
          structuredClone({
            ...b,
            container: this.near(actor, b.position) ? b.container : undefined,
          }),
        ),
      },
      mutations: [...this.mutations.values()].filter(
        (m) =>
          Math.abs(m.chunkX - Math.floor(actor.controller.position.x / 128)) <=
            4 &&
          Math.abs(m.chunkZ - Math.floor(actor.controller.position.z / 128)) <=
            4,
      ),
      technology: {
        ...this.stations.snapshot(),
        stations: Object.fromEntries(
          Object.entries(this.stations.snapshot().stations).filter(([id]) =>
            pieces.some((p) => p.id === id),
          ),
        ),
      },
      animals: this.animals.nearby(
        actor.controller.position.x,
        actor.controller.position.z,
      ),
      fishing: this.fishingState(actor.id),
      elapsed: this.clock.state.elapsed,
      weatherTime: this.weather.time,
    };
  }
  fishingState(id: string): NearbyWorld["fishing"] {
    const p = this.players.get(id)!;
    return {
      phase: p.fishing.phase,
      tension: p.fishing.tension,
      progress: p.fishing.progress,
      message: p.fishing.message,
      charge: p.fishing.charge,
      point: p.fishing.phase === "idle" ? null : p.bobber,
    };
  }
}
