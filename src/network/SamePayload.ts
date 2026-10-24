/** Compare decoded JSON read models without serializing/cloning unchanged packets. */
export function samePayload(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  )
    return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++)
      if (!samePayload(a[i], b[i])) return false;
    return true;
  }
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  for (const key in left) {
    if (!Object.hasOwn(right, key) || !samePayload(left[key], right[key]))
      return false;
  }
  for (const key in right) if (!Object.hasOwn(left, key)) return false;
  return true;
}
