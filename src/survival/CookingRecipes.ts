export interface CookingRecipe {
  input: string;
  output: string;
  label: string;
  duration: number;
}
/** All station recipes share the same escrow, fuel, cancellation and output transfer path. */
export const COOKING_RECIPES: Record<string, CookingRecipe> = {
  ...Object.fromEntries(
    ["raw-fish", "trout", "carp", "perch", "cod", "mackerel"].map((input) => [
      input,
      { input, output: "cooked-fish", label: "Cook fish", duration: 300 },
    ]),
  ),
  mushrooms: {
    input: "mushrooms",
    output: "cooked-mushrooms",
    label: "Cook mushrooms",
    duration: 360,
  },
  "dirty-water": {
    input: "dirty-water",
    output: "clean-water",
    label: "Boil water flask",
    duration: 360,
  },
  "raw-meat": {
    input: "raw-meat",
    output: "cooked-meat",
    label: "Cook meat",
    duration: 480,
  },
  "small-raw-meat": {
    input: "small-raw-meat",
    output: "cooked-small-meat",
    label: "Cook small meat",
    duration: 240,
  },
};
