import { uiBindings } from "../ui/react/bridge/UIBindings";
import type { PlayerController } from "../player/PlayerController";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import type { InteractionSystem } from "../interaction/InteractionSystem";

export class SurvivalHUD {
  private elapsed = 0;
  private messageUntil = 0;
  private values = new Map<string, string>();
  private set(id: string, value: string): void {
    if (this.values.get(id) === value) return;
    this.values.set(id, value);
    uiBindings.text(id, value);
  }
  message(text: string): void {
    this.set("survival-message", text);
    this.messageUntil = performance.now() + 3500;
  }
  update(
    dt: number,
    player: PlayerController,
    physics: PhysicsWorld,
    interaction: InteractionSystem,
    flying: boolean,
    chunkSize: number,
  ): void {
    this.elapsed += dt;
    if (this.elapsed < 0.1) return;
    this.elapsed = 0;
    const health = Math.ceil(player.stats.health),
      stamina = Math.round(player.stats.stamina);
    this.set("health-value", `${health} / ${player.stats.config.maxHealth}`);
    this.set("stamina-value", `${stamina} / ${player.stats.config.maxStamina}`);
    for (const [id, value, max] of [
      ["health-bar", health, player.stats.config.maxHealth],
      ["stamina-bar", stamina, player.stats.config.maxStamina],
    ] as const) {
      const key = `${id}:value`,
        str = String(value);
      if (this.values.get(key) !== str) {
        uiBindings.style(id, "transform", `scaleX(${value / max})`);
        uiBindings.attribute(
          id.replace("-bar", "-track"),
          "aria-valuenow",
          str,
        );
        this.values.set(key, str);
      }
    }
    this.set(
      "movement-state",
      flying ? "DEBUG FLIGHT" : player.state.toUpperCase(),
    );
    this.set(
      "ladder-status",
      player.ladder.active ? `CLIMBING · ${player.ladder.hint}` : "",
    );
    uiBindings.hidden("ladder-status", !player.ladder.active);
    this.set(
      "interaction-label",
      !flying && interaction.current ? interaction.current.prompt : "",
    );
    uiBindings.hidden("interaction-prompt", flying || !interaction.current);
    this.set(
      "player-debug",
      `${flying ? "Debug flight" : player.state} · grounded ${player.grounded ? "yes" : "no"}\nVertical ${player.verticalVelocity.toFixed(2)} m/s · horizontal ${player.horizontalSpeed.toFixed(2)} m/s\nPlayer ${player.position.x.toFixed(2)}, ${player.position.y.toFixed(2)}, ${player.position.z.toFixed(2)}\nChunk ${Math.floor(player.position.x / chunkSize)}, ${Math.floor(player.position.z / chunkSize)} · colliders ${physics.colliderCount}\nStamina ${stamina} / ${player.stats.config.maxStamina}`,
    );
    // Expose observable diagnostics for browser QA without coupling physics to UI.
    uiBindings.attribute(
      "player-debug",
      "data-state",
      JSON.stringify({
        state: player.state,
        grounded: player.grounded,
        crouching: player.crouching,
        x: player.position.x,
        y: player.position.y,
        z: player.position.z,
        stamina: player.stats.stamina,
        colliders: physics.colliderCount,
        flying,
      }),
    );
    if (performance.now() > this.messageUntil) this.set("survival-message", "");
  }
}
