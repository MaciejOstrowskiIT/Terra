import type { WorkspaceClientAPI } from "../core/GameClientAPI";
import type { OperationResult } from "../inventory/InventoryService";
import type { World } from "../world/World";
/** Network client capabilities consumed by presentation; rewards remain server commands. */
export interface MultiplayerClientAPI extends WorkspaceClientAPI {
  readonly world: World;
  readonly connectionState: string;
  readonly nearbyPlayers: number;
  readonly interactionHint: string;
  readonly fishing:
    { phase: string; message: string; progress: number } | undefined;
  readonly simulation: {
    latencyMs: number;
    jitterMs: number;
    inputLossPercent: number;
  };
  readonly testing: {
    available(): boolean;
    authorized(): boolean;
    authenticate(key: string): Promise<OperationResult>;
    grant(item: string, quantity: number): Promise<OperationResult>;
    setFreeBuild(enabled: boolean): Promise<OperationResult>;
  };
  disconnect(): Promise<void>;
  dropConnection(): void;
  resync(): void;
  networkReport(): string;
}
