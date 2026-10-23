/** Server-owned spatial membership. Unsubscription never removes simulation data. */
export class InterestGrid<T> {
  readonly cells = new Map<string, Map<string, T>>();
  private entries = new Map<
    string,
    { key: string; value: T; x: number; z: number }
  >();
  constructor(readonly cellSize = 64) {}
  upsert(id: string, value: T, x: number, z: number): void {
    const key = `${Math.floor(x / this.cellSize)},${Math.floor(z / this.cellSize)}`;
    const old = this.entries.get(id);
    if (old?.key !== key) {
      this.remove(id);
      if (!this.cells.has(key)) this.cells.set(key, new Map());
    }
    this.cells.get(key)!.set(id, value);
    this.entries.set(id, { key, value, x, z });
  }
  remove(id: string): void {
    const old = this.entries.get(id);
    if (!old) return;
    const cell = this.cells.get(old.key)!;
    cell.delete(id);
    if (!cell.size) this.cells.delete(old.key);
    this.entries.delete(id);
  }
  retain(ids: ReadonlySet<string>): void {
    for (const id of this.entries.keys()) if (!ids.has(id)) this.remove(id);
  }
  query(x: number, z: number, radius: number): Map<string, T> {
    const found = new Map<string, T>();
    for (
      let cz = Math.floor((z - radius) / this.cellSize);
      cz <= Math.floor((z + radius) / this.cellSize);
      cz++
    )
      for (
        let cx = Math.floor((x - radius) / this.cellSize);
        cx <= Math.floor((x + radius) / this.cellSize);
        cx++
      ) {
        const cell = this.cells.get(`${cx},${cz}`);
        if (!cell) continue;
        for (const [id, value] of cell) {
          const p = this.entries.get(id)!;
          if ((p.x - x) ** 2 + (p.z - z) ** 2 <= radius ** 2)
            found.set(id, value);
        }
      }
    return found;
  }
  interest(
    x: number,
    z: number,
    seen: ReadonlySet<string>,
    enter: number,
    leave: number,
  ): Map<string, T> {
    const found = this.query(x, z, leave);
    for (const id of found.keys()) {
      const p = this.entries.get(id)!;
      if (!seen.has(id) && (p.x - x) ** 2 + (p.z - z) ** 2 > enter ** 2)
        found.delete(id);
    }
    return found;
  }
}
