/** Reserved isolated presentation sandboxes; ordinary seeded worlds are unchanged. */
export const isBlankSeed = (seed: string): boolean =>
  seed === "blank" || seed === "blankgrass";
