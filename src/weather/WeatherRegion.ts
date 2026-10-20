import { hashSeed } from "../utils/SeededRandom";
export interface WeatherClimate {
  temperature: number;
  moisture: number;
}
export interface WeatherCell extends WeatherClimate {
  x: number;
  z: number;
  id: string;
}
export class WeatherRegions {
  readonly size = 1536;
  readonly capacity = 64;
  private cache = new Map<string, WeatherCell>();
  constructor(
    readonly key: string,
    private climate: (x: number, z: number) => WeatherClimate,
  ) {}
  random(x: number, z: number, epoch: number, salt: string): number {
    return hashSeed(`${this.key}:${x},${z}:${epoch}:${salt}`) / 4294967296;
  }
  get(x: number, z: number): WeatherCell {
    const id = `${x},${z}`,
      old = this.cache.get(id);
    if (old) {
      this.cache.delete(id);
      this.cache.set(id, old);
      return old;
    }
    const cell = { x, z, id, ...this.climate(x * this.size, z * this.size) };
    this.cache.set(id, cell);
    if (this.cache.size > this.capacity)
      this.cache.delete(this.cache.keys().next().value!);
    return cell;
  }
  climateAt(x: number, z: number): WeatherClimate {
    return this.climate(x, z);
  }
  get count(): number {
    return this.cache.size;
  }
}
