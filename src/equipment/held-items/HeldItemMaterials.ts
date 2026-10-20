import * as THREE from "three/webgpu";

/** Materiały FPP: rysujemy nad sceną tak jak w oryginalnym rendererze. */
export function createHeldItemMaterials() {
  const surface = (
    color: string,
    roughness = 0.88,
    metalness = 0,
  ): THREE.MeshStandardNodeMaterial =>
    new THREE.MeshStandardNodeMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
      depthTest: false,
      depthWrite: false,
    });

  const flame = (color: string): THREE.MeshBasicNodeMaterial =>
    new THREE.MeshBasicNodeMaterial({
      color,
      depthTest: false,
      depthWrite: false,
    });

  return {
    wood: surface("#795135"),
    woodLight: surface("#a57a4b"),
    woodDark: surface("#422a1e"),
    leather: surface("#573b2b"),
    cord: surface("#c4aa78"),
    iron: surface("#747e83", 0.54, 0.58),
    ironLight: surface("#aeb9bd", 0.43, 0.55),
    ironDark: surface("#3e494e", 0.68, 0.48),
    stone: surface("#87918d"),
    brass: surface("#a88749", 0.4, 0.65),
    flame: flame("#ff861e"),
    flameCore: flame("#ffdb73"),
    line: surface("#a4afa3"),
  };
}

export type HeldItemMaterials = ReturnType<typeof createHeldItemMaterials>;
