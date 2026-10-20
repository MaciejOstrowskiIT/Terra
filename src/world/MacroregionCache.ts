import { hashSeed } from "../utils/SeededRandom";
import type { MacroTerrain } from "./MacroTerrain";
import type { RegionalHydrology, RiverEdge, Lake } from "./RegionalHydrology";
import type { RegionInfo } from "./WorldGenerator";
export interface Macroregion extends RegionInfo {
  x: number;
  z: number;
  edges: RiverEdge[];
  waterBodies: Lake[];
}
/** Descriptors contain only data derived from world coordinates, with a strict LRU cap. */
export class MacroregionCache {
  readonly size = 1536;
  readonly capacity = 24;
  private cache = new Map<string, Macroregion>();
  private waterComplete = new WeakSet<Macroregion>();
  constructor(
    private base: MacroTerrain,
    private hydro: RegionalHydrology,
  ) {}
  get count(): number {
    return this.cache.size;
  }
  get(x: number, z: number, includeWater = true): Macroregion {
    const mx = Math.floor(x / this.size),
      mz = Math.floor(z / this.size),
      key = `${mx},${mz}`,
      old = this.cache.get(key);
    if (old) {
      this.cache.delete(key);
      this.cache.set(key, old);
      if (includeWater) this.populateWater(old);
      return old;
    }
    const fields = this.base.fields(
        (mx + 0.5) * this.size,
        (mz + 0.5) * this.size,
      ),
      climate = this.base.climate(
        (mx + 0.5) * this.size,
        (mz + 0.5) * this.size,
        fields.height,
      ),
      edges: RiverEdge[] = [],
      waterBodies: Lake[] = [];
    const terrain =
      fields.continentalness < -0.15
        ? "Coastal archipelago"
        : fields.peaks > 0.15
          ? "Mountain range"
          : fields.plateau > 0.45
            ? "Plateau country"
            : climate.moisture > 0.64
              ? "Wet lowlands"
              : "Rolling valleys";
    const adjectives = [
        "Amber",
        "Silver",
        "Misty",
        "Ancient",
        "Windward",
        "Copper",
        "Quiet",
        "Wild",
      ],
      name = `${adjectives[hashSeed(this.base.config.seed + key) % adjectives.length]} ${terrain.toLowerCase()}`;
    const region: Macroregion = {
      id: `g2:${mx},${mz}`,
      x: mx,
      z: mz,
      name,
      terrain,
      temperature: climate.temperature,
      moisture: climate.moisture,
      elevation: fields.height,
      biomes:
        climate.temperature < 0.35
          ? ["Tundra", "Pine Forest", "Snowy mountains"]
          : climate.moisture < 0.4
            ? ["Desert", "Grasslands", "Mountains"]
            : ["Forest", "Autumn Forest", "Grasslands", "Swamp"],
      rivers: edges.length,
      lakes: waterBodies.length,
      edges,
      waterBodies,
    };
    this.cache.set(key, region);
    if (this.cache.size > this.capacity)
      this.cache.delete(this.cache.keys().next().value!);
    if (includeWater) this.populateWater(region);
    return region;
  }
  private populateWater(region: Macroregion): void {
    if (this.waterComplete.has(region)) return;
    const cells = this.size / this.hydro.spacing;
    for (let iz = region.z * cells; iz < (region.z + 1) * cells; iz++)
      for (let ix = region.x * cells; ix < (region.x + 1) * cells; ix++) {
        const f = this.hydro.feature(ix, iz);
        if (f.river) region.edges.push(f.river);
        if (f.lake) region.waterBodies.push(f.lake);
      }
    region.rivers = region.edges.length;
    region.lakes = region.waterBodies.length;
    this.waterComplete.add(region);
  }
}
