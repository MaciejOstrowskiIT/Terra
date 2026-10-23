import { z } from "zod";
import { defaultConfig } from "../src/world/types";
const integer = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);
export function serverConfig(env = process.env) {
  // Existing world records include this legacy presentation shape in their
  // metadata. Client graphics defaults must not change the authoritative save identity.
  const {
    simulationDistance: _simulation,
    objectDetail: _objects,
    ...worldDefaults
  } = defaultConfig;
  const e = z
    .object({
      PORT: integer(2567, 1, 65535),
      MAX_PLAYERS: integer(8, 2, 8),
      TICK_RATE: integer(30, 10, 60),
      PATCH_RATE: integer(15, 5, 30),
      AOI_RADIUS: integer(160, 64, 512),
      AOI_HYSTERESIS: integer(32, 8, 128),
      INTERACTION_RADIUS: integer(80, 16, 160),
      LANDMARK_RADIUS: integer(384, 160, 1024),
      INTERPOLATION_MS: integer(120, 50, 300),
      WORLD_SEED: z.string().min(1).max(128).default("shared-alpine-1"),
      WORLD_ID: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,64}$/)
        .default("terra-main"),
      GENERATOR_VERSION: z.coerce
        .number()
        .pipe(z.union([z.literal(1), z.literal(2)]))
        .default(2),
      ALLOWED_ORIGINS: z
        .string()
        .default("http://localhost:5173,http://127.0.0.1:5173"),
      DATABASE_URL: z.string().optional(),
      ADMIN_TOKEN: z.string().optional(),
      TEST_TOOLS_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
      MODS_DIRECTORY: z.string().min(1).optional(),
    })
    .parse(env);
  if (
    env.NODE_ENV === "production" &&
    (!e.DATABASE_URL || !e.ADMIN_TOKEN || e.ADMIN_TOKEN.length < 32)
  )
    throw new Error(
      "Production requires DATABASE_URL and ADMIN_TOKEN (32+ characters)",
    );
  return {
    ...e,
    origins: e.ALLOWED_ORIGINS.split(",").map((s) => s.trim()),
    world: {
      ...worldDefaults,
      renderDistance: 8,
      seed: e.WORLD_SEED,
      generatorVersion: e.GENERATOR_VERSION,
      waterVersion: 5 as const,
      caveVersion: 0 as const,
    },
  };
}
export type ServerConfig = ReturnType<typeof serverConfig>;
