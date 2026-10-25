export const WHEEL_PAGE_SIZE = 12;

export function wheelPage<T>(items: readonly T[], requested: number) {
  const pages = Math.max(1, Math.ceil(items.length / WHEEL_PAGE_SIZE));
  const page = Math.max(0, Math.min(pages - 1, requested));
  return {
    page,
    pages,
    items: items.slice(page * WHEEL_PAGE_SIZE, (page + 1) * WHEEL_PAGE_SIZE),
  };
}

export function wheelPoint(radius: number, angle: number): [number, number] {
  return [260 + Math.sin(angle) * radius, 260 - Math.cos(angle) * radius];
}

/** Hit-test the same annulus used by the SVG, in its 520 × 520 viewBox. */
export function wheelHit(x: number, y: number, count: number): number | null {
  const dx = x - 260,
    dy = y - 260;
  const radius = Math.hypot(dx, dy);
  if (count < 1 || radius < 160 || radius > 246) return null;
  const angle = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
  return Math.floor(angle / ((Math.PI * 2) / count) + 0.5) % count;
}

export function wheelSector(index: number, count: number): string {
  const step = (Math.PI * 2) / Math.max(1, count);
  const start = index * step - step / 2 + 0.012;
  const end = start + step - 0.024;
  const a = wheelPoint(246, start),
    b = wheelPoint(246, end);
  const c = wheelPoint(160, end),
    d = wheelPoint(160, start);
  const large = end - start > Math.PI ? 1 : 0;
  return `M${a} A246,246 0 ${large} 1 ${b} L${c} A160,160 0 ${large} 0 ${d} Z`;
}
