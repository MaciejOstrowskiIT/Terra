// Compatibility entry point for the existing harvesting rules.
export {
  ITEMS,
  itemRegistry,
  ItemRegistry,
  type ItemDefinition,
} from "./ItemRegistry";
export const developerLoadout = (): (string | null)[] => [
  null,
  "stone-axe",
  "stone-pickaxe",
  "wooden-club",
  null,
  null,
];
