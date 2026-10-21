import { mkdir, open, access } from "node:fs/promises";
import { randomBytes } from "node:crypto";

// Exclusive creation preserves credentials, server identity and existing saves.
await mkdir(".secrets", { recursive: true });
await mkdir(".docker-local", { recursive: true });
for (const name of [
  "stage20-postgres-password",
  "stage20-server-admin-token",
]) {
  try {
    const file = await open(`.secrets/${name}`, "wx", 0o600);
    try {
      await file.writeFile(randomBytes(32).toString("hex"));
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}
const path = ".docker-local/stage20.env";
try {
  await access(path);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(`COMPOSE_PROFILES=multiplayer
COMPOSE_PROJECT_NAME=terra-stage20
APP_IMAGE=terra-stage20-client:local
GAME_SERVER_IMAGE=terra-stage20-server:local
BIND_ADDRESS=127.0.0.1
HTTP_PORT=8088
GAME_SERVER_PORT=2572
VITE_GAME_SERVER_URL=http://localhost:2572
WORLD_ID=terra-stage20-local
WORLD_SEED=shared-alpine-1
GENERATOR_VERSION=2
MAX_PLAYERS=8
TICK_RATE=30
PATCH_RATE=15
ALLOWED_ORIGINS=http://localhost:8088,http://127.0.0.1:8088,http://localhost:5173,http://127.0.0.1:5173,http://localhost:5181,http://127.0.0.1:5181,http://localhost:5182,http://127.0.0.1:5182
POSTGRES_PASSWORD_FILE=./.secrets/stage20-postgres-password
SERVER_ADMIN_TOKEN_FILE=./.secrets/stage20-server-admin-token
`);
  } finally {
    await file.close();
  }
}
console.info(
  `Local multiplayer configuration ready: ${path} (existing files preserved).`,
);
