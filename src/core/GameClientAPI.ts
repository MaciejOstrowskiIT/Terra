import type { RenderPreparation } from "./RenderPreparation";
import type * as THREE from "three/webgpu";
import type { BuildingController } from "../building/BuildingController";
import type { BuildingType, Vec3 } from "../building/BuildingRegistry";
import type { CombatSystem } from "../combat/CombatSystem";
import type { FrameMetrics } from "../debug/FrameMetrics";
import type { InteractionSystem } from "../interaction/InteractionSystem";
import type { WorldMutationStore } from "../persistence/WorldMutationStore";
import type { PhysicsDebugView } from "../physics/PhysicsDebugView";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { FirstPersonCameraController } from "../player/FirstPersonCameraController";
import type { PlayerController } from "../player/PlayerController";
import type { EngineProfiler } from "../profiling/EngineProfiler";
import type { GatheringSystem } from "../resources/GatheringSystem";
import type { MaterialKind, ResourceKind } from "../resources/ResourceIdentity";
import type { FoodWorld } from "../survival/FoodWorld";

import type { UndergroundWorldManager } from "../underground/UndergroundWorldManager";
import type { WaterVolumeSystem } from "../water/WaterVolumeSystem";
import type { WeatherManager } from "../weather/WeatherManager";
import type { AnimalWorld } from "../wildlife/AnimalWorld";
import type { World } from "../world/World";
import type { WorldConfig } from "../world/types";
import type { AdaptiveResolution } from "./AdaptiveResolution";
import type { CameraController } from "./CameraController";
import type { InputManager } from "./InputManager";

/** Shared local presentation ports. Multiplayer supplies server-command callbacks. */
export interface WorkspaceClientAPI {
  readonly mutations: WorldMutationStore;
  readonly input: InputManager;
  readonly player: PlayerController;
  readonly builder: BuildingController;
  readonly canOpenUI: boolean;
  readonly flying: boolean;
  readonly multiplayer: boolean;
  exitFlight(): void;
  exitVehicle(): void;
  stopCamera(): void;
  clearTarget(): void;
  respawn(): void;
  useItem(slot: number): void;
}
/** Live service references and explicit commands, without access to Engine internals. */
export interface GameClientAPI extends WorkspaceClientAPI {
  readonly disposed: boolean;
  readonly config: WorldConfig;
  readonly world: World;
  readonly controls: CameraController;
  readonly quality: AdaptiveResolution;
  readonly weather: WeatherManager;
  readonly underground: UndergroundWorldManager;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly physics: PhysicsWorld;
  readonly physicsDebug: PhysicsDebugView;
  readonly profiling: EngineProfiler;
  readonly combat: CombatSystem;
  readonly look: FirstPersonCameraController;
  readonly animals: AnimalWorld;
  readonly food: FoodWorld;
  readonly gathering: GatheringSystem;
  readonly interaction: InteractionSystem;
  readonly water: WaterVolumeSystem;
  readonly metrics: FrameMetrics;
  regenerate(): Promise<void>;
  toggleFly(): void;
  inspectWater(): void;
  inspectSpring(): void;
  beginSpawn(keepCandidate?: boolean, preferred?: Vec3): void;
  inspectPlacedBuilding(type: BuildingType): void;
  approachResource(kind: ResourceKind): void;
  resetSavedWorld(): Promise<void>;
  createVerticalDemo(): void;
  inspectBuildingSite(): void;
  completeTestShelter(): void;
  feetPosition(): Vec3;
}
/** Presentation capabilities required by the engine, independent of the UI implementation. */
export interface GameViewPort {
  readonly canvas: HTMLCanvasElement;
  initialize(production: boolean): void;
  setBackend(webgpu: boolean): void;
  setFlight(flying: boolean): void;
  setLoading(visible: boolean, title?: string, detail?: string): void;
  setRecoverableError(enabled: boolean): void;
  setStreamStatus(text: string): void;
}
export interface StartupPresentationPort {
  readonly ready: boolean;
  begin(): void;
  afterRender(
    world: World,
    preparation: RenderPreparation,
    renderer: THREE.WebGPURenderer,
    position: THREE.Vector3,
    ground: boolean,
    frameMs: number,
    workMs: number,
  ): boolean;
}
/** The engine depends on this lifecycle/notification port, not concrete React panels. */
export interface GameUIRuntime {
  readonly view: GameViewPort;
  readonly startup: StartupPresentationPort;
  readonly inventoryOpen: boolean;
  readonly containerOpen: boolean;
  readonly fireOpen: boolean;
  readonly overlayOpen: boolean;
  readonly instrumentation: { target: object; method: string; name: string }[];
  initialize(): void;
  bind(signal: AbortSignal): void;
  tick(dt: number, gatheringEnabled: boolean): void;
  renderHUD(dt: number, simulationDelta: number): void;
  message(text: string): void;
  inventoryNotice(text: string): void;
  openContainer(id: string): boolean;
  openFire(id: string): boolean;
  toggleInventory(): void;
  closeContainer(): void;
  closeFire(): void;
  closeSettings(): void;
  prepareDiagnostics(): boolean;
  diagnosticsClosed(): void;
  closeWorkspaces(force?: boolean): boolean;
  resetFeedback(): void;
  refreshSurvival(): void;
  swing(): void;
  reward(amount: number, material: MaterialKind): void;
  syncSeed(seed: string): void;
  dispose(): void;
}
