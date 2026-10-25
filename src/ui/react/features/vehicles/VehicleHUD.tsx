import "./vehicles.css";
import { createUIRoot } from "../../bridge/createUIRoot";
import type { PlayerController } from "../../../../player/PlayerController";
import type { VehicleStore } from "../../../../vehicles/VehicleStore";
import { vehicleRegistry } from "../../../../vehicles/VehicleRegistry";

/** Presentation only; the exit callback uses the same validated command as E. */
export class VehicleHUD {
  private host = document.createElement("div");
  private root = createUIRoot(this.host, "VehicleHUD");
  private key = "";
  private next = 0;
  constructor(
    private player: PlayerController,
    private store: VehicleStore,
    private exit: () => void,
  ) {
    document.body.append(this.host);
  }
  update(now: number): void {
    if (now < this.next) return;
    this.next = now + 100;
    const seat = this.player.mounted;
    const record = seat && this.store.records.get(seat.id);
    const definition = record && vehicleRegistry.get(record.definition);
    const speed = record ? Math.round(Math.hypot(...record.velocity) * 3.6) : 0;
    const key =
      seat && record
        ? `${seat.id}:${seat.seat}:${speed}:${Math.ceil(record.health)}`
        : "idle";
    if (key === this.key) return;
    this.key = key;
    this.root.render(
      seat && record && definition ? (
        <aside aria-label="Vehicle controls" className="vehicle-hud">
          <strong>
            {definition.name} · {seat.seat === 0 ? "Driver" : "Passenger"}
          </strong>
          <div>
            {speed} km/h · Durability {Math.ceil(record.health)} /{" "}
            {definition.durability}
          </div>
          <div>
            {seat.seat === 0
              ? definition.type === "WATER"
                ? "WASD · Paddle / turn"
                : "WASD · Shift pedal faster · Space brake"
              : "Look around while the driver steers"}
          </div>
          <button type="button" onClick={this.exit}>
            E · Exit vehicle
          </button>
        </aside>
      ) : null,
    );
  }
  dispose(): void {
    this.root.unmount();
    this.host.remove();
  }
}
