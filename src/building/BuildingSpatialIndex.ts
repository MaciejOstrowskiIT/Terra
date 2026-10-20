import type { PlacedBuilding } from "./BuildingTypes";
export class BuildingSpatialIndex {
  private cells = new Map<string, Set<string>>();
  readonly size = 128;
  clear(): void {
    this.cells.clear();
  }
  add(p: PlacedBuilding): void {
    const key = `${Math.floor(p.position[0] / this.size)},${Math.floor(p.position[2] / this.size)}`,
      cell = this.cells.get(key) ?? new Set<string>();
    cell.add(p.id);
    this.cells.set(key, cell);
  }
  remove(p: PlacedBuilding): void {
    const key = `${Math.floor(p.position[0] / this.size)},${Math.floor(p.position[2] / this.size)}`,
      cell = this.cells.get(key);
    cell?.delete(p.id);
    if (!cell?.size) this.cells.delete(key);
  }
  query(x: number, z: number, radius: number): string[] {
    const ids: string[] = [];
    for (
      let cz = Math.floor((z - radius) / this.size);
      cz <= Math.floor((z + radius) / this.size);
      cz++
    )
      for (
        let cx = Math.floor((x - radius) / this.size);
        cx <= Math.floor((x + radius) / this.size);
        cx++
      )
        for (const id of this.cells.get(`${cx},${cz}`) ?? []) ids.push(id);
    return ids;
  }
}
