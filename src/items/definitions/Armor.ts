import type { ItemDefinition } from "../ItemTypes";
import type { ItemRegistry } from "../ItemRegistry";

const definitions: ItemDefinition[] = [
  {
      id: "leather-hood",
      name: "Leather Hood",
      description:
        "Head armor. Equip from the pack; protects against location-specific damage.",
      icon: "hood",
      category: "armor",
      maxStack: 1,
      weight: 0.5,
      durability: 80,
      armor: {
        slot: "head",
        mitigation: { blunt: 0.12, slashing: 0.25, piercing: 0.18 },
      },
    },
  {
      id: "leather-chestpiece",
      name: "Leather Chestpiece",
      description: "Torso armor. Reduces damage and wears on successful hits.",
      icon: "armor",
      category: "armor",
      maxStack: 1,
      weight: 2,
      durability: 140,
      armor: {
        slot: "chest",
        mitigation: { blunt: 0.2, slashing: 0.3, piercing: 0.22 },
      },
    },
  {
      id: "leather-pants",
      name: "Leather Pants",
      description: "Leg armor. Mitigates limb hits; broken armor is removed.",
      icon: "pants",
      category: "armor",
      maxStack: 1,
      weight: 1.2,
      durability: 110,
      armor: {
        slot: "legs",
        mitigation: { blunt: 0.15, slashing: 0.25, piercing: 0.18 },
      },
    },
];

export function registerArmor(registry: ItemRegistry): void {
  for (const definition of definitions) registry.register(definition);

  for (const [id, slot] of [
    ["bronze-chestplate", "chest"],
    ["iron-helmet", "head"],
    ["iron-chestplate", "chest"],
    ["iron-leggings", "legs"],
  ] as const) {
    const iron = id.startsWith("iron"),
      v = iron ? 0.45 : 0.35;
    registry.register({
      id,
      name: id
        .split("-")
        .map((s) => s[0].toUpperCase() + s.slice(1))
        .join(" "),
      description:
        "Forged armor. Equip in the matching armor slot. Supports upgrades and repair.",
      icon: slot === "head" ? "hood" : slot === "legs" ? "pants" : "armor",
      category: "armor",
      maxStack: 1,
      weight: 3,
      durability: iron ? 300 : 220,
      armor: {
        slot,
        mitigation: { blunt: v * 0.8, slashing: v, piercing: v * 0.9 },
      },
    });
  }
}
