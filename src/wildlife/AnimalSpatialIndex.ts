export class AnimalSpatialIndex<
  T extends { id: string; position: [number, number, number] },
> {
  private cells = new Map<string, Map<string, T>>();
  private addresses = new Map<string, string>();
  update(item: T): void {
    const key = `${Math.floor(item.position[0] / 24)},${Math.floor(item.position[2] / 24)}`;
    if (this.addresses.get(item.id) === key) return;
    this.remove(item.id);
    let cell = this.cells.get(key);
    if (!cell) {
      cell = new Map();
      this.cells.set(key, cell);
    }
    cell.set(item.id, item);
    this.addresses.set(item.id, key);
  }
  remove(id: string): void {
    const key = this.addresses.get(id);
    if (key === undefined) return;
    const cell = this.cells.get(key);
    cell?.delete(id);
    if (!cell?.size) this.cells.delete(key);
    this.addresses.delete(id);
  }
  clear(): void {
    this.cells.clear();
    this.addresses.clear();
  }
  rebuild(items: Iterable<T>): void {
    this.clear();
    for (const item of items) this.update(item);
  }
  nearby(x: number, z: number, radius: number): T[] {
    const out: T[] = [];
    for (
      let cz = Math.floor((z - radius) / 24);
      cz <= Math.floor((z + radius) / 24);
      cz++
    )
      for (
        let cx = Math.floor((x - radius) / 24);
        cx <= Math.floor((x + radius) / 24);
        cx++
      )
        for (const a of this.cells.get(`${cx},${cz}`)?.values() ?? [])
          if (Math.hypot(a.position[0] - x, a.position[2] - z) <= radius)
            out.push(a);
    return out;
  }
}
