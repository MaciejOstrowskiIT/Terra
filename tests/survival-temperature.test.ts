import { describe, it, expect } from "vitest";
import { InventoryService } from "../src/inventory/InventoryService";
import { BuildingService } from "../src/building/BuildingService";
import { CraftingService } from "../src/crafting/CraftingService";
import {
  SurvivalService,
  type Environment,
} from "../src/survival/SurvivalService";
import { survivalWarning } from "../src/survival/SurvivalWarnings";
import { EFFECTS } from "../src/survival/StatusEffects";

const service = () => {
  const inventory = new InventoryService();
  return new SurvivalService(
    inventory,
    new BuildingService(inventory),
    new CraftingService(inventory),
  );
};
const cold: Environment = {
  position: [0, 0, 0],
  temperature: 6,
  weatherWetting: 5,
  windChill: 3,
  sheltered: false,
  heat: 0,
  inWater: false,
  moving: false,
  sprinting: false,
};
const advance = (s: SurvivalService, seconds: number, e = cold, dt = 1) => {
  for (let i = 0; i < Math.round(seconds / dt); i++) s.step(dt, e);
};

describe("readable and gradual cold exposure", () => {
  it("allows several minutes to react to cool rain before taking cold damage", () => {
    const s = service();
    advance(s, 180);
    expect(s.stats.bodyTemperature).toBeGreaterThan(35);
    expect(s.stats.health).toBe(100);
    expect(s.effects.has("freezing")).toBe(false);
    expect(s.effects.has("cold")).toBe(true);
    advance(s, 180);
    expect(s.effects.has("freezing")).toBe(true);
    expect(s.stats.health).toBeGreaterThan(90);
  });
  it("reduces freezing damage to 7.2 HP per real minute and preserves frame-independent cooling", () => {
    const a = service(),
      b = service();
    a.stats.bodyTemperature = b.stats.bodyTemperature = 34;
    advance(a, 60);
    advance(b, 60, cold, 1 / 60);
    expect(a.stats.health).toBeCloseTo(92.8, 6);
    expect(b.stats.health).toBeCloseTo(a.stats.health, 6);
    expect(b.stats.bodyTemperature).toBeCloseTo(a.stats.bodyTemperature, 1);
  });
  it("keeps warming responsive and stops cold damage after reaching a lit sheltered heat source", () => {
    const s = service();
    s.stats.bodyTemperature = 34;
    s.stats.wetness = 100;
    advance(s, 45, {
      ...cold,
      temperature: 18,
      weatherWetting: 0,
      windChill: 0,
      sheltered: true,
      heat: 15,
    });
    expect(s.stats.bodyTemperature).toBeGreaterThan(36);
    expect(s.effects.has("freezing")).toBe(false);
    expect(s.stats.health).toBeGreaterThan(98);
  });
  it("shows an early warning without claiming damage and explains the real rate when freezing", () => {
    const warning = survivalWarning(35.6, [{ id: "cold" }]);
    expect(warning?.severity).toBe("warning");
    expect(warning?.detail).toContain("no cold damage yet");
    const damage = survivalWarning(34.7, [{ id: "wet" }, { id: "freezing" }]);
    expect(damage?.title).toContain(
      `−${(EFFECTS.freezing.damage * 60).toFixed(1)} HP/min`,
    );
    expect(damage?.detail).toContain("34.7 °C");
    expect(damage?.hint).toContain("campfire");
    expect(survivalWarning(37, [])).toBeNull();
    expect(survivalWarning(34, [{ id: "freezing" }], false)).toBeNull();
    expect(survivalWarning(34, [{ id: "freezing" }], true, true)).toBeNull();
  });
  it("reports all simultaneous damage sources rather than mislabelling them as temperature", () => {
    const notice = survivalWarning(34, [
      { id: "freezing" },
      { id: "dehydrated" },
    ]);
    expect(notice?.title).toContain("Dehydrated");
    expect(notice?.title).toContain("Freezing");
    expect(notice?.title).toContain("−67.2 HP/min");
    expect(notice?.hint).toContain("clean water");
    expect(survivalWarning(37, [{ id: "food-poisoning" }])?.title).toContain(
      "Food poisoning",
    );
  });
});
