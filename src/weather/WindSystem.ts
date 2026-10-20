export function gustAt(time: number, x: number, z: number): number {
  return (
    0.85 +
    0.1 * Math.sin(time * 0.12 + x * 0.0007) +
    0.05 * Math.sin(time * 0.37 - z * 0.001)
  );
}
export function windChill(
  temperature: number,
  speed: number,
  exposure: number,
): number {
  return temperature < 12
    ? Math.min(12, speed * 0.4) * Math.max(0, Math.min(1, exposure))
    : speed * 0.04 * exposure;
}
