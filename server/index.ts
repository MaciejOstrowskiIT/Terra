import { serverConfig } from "./Config";
import { MemoryDatabase, PostgresDatabase } from "./Database";
import { createGameServer } from "./Server";
import { readFile } from "node:fs/promises";
const env = { ...process.env };
if (env.ADMIN_TOKEN_FILE)
  env.ADMIN_TOKEN = (await readFile(env.ADMIN_TOKEN_FILE, "utf8")).trim();
if (!env.DATABASE_URL && env.DB_PASSWORD_FILE) {
  const password = (await readFile(env.DB_PASSWORD_FILE, "utf8")).trim();
  env.DATABASE_URL = `postgresql://${encodeURIComponent(env.DB_USER ?? "terra")}:${encodeURIComponent(password)}@${env.DB_HOST ?? "postgres"}:5432/${encodeURIComponent(env.DB_NAME ?? "terra")}`;
}
const config = serverConfig(env);
if (
  !config.DATABASE_URL &&
  (process.env.NODE_ENV === "production" || process.env.ALLOW_EPHEMERAL !== "1")
)
  throw new Error(
    "Set DATABASE_URL, or explicitly ALLOW_EPHEMERAL=1 for non-persistent development",
  );
const database = config.DATABASE_URL
  ? new PostgresDatabase(config.DATABASE_URL)
  : new MemoryDatabase();
const game = await (async () => {
  try {
    if (database instanceof PostgresDatabase) await database.migrate();
    return await createGameServer(config, database);
  } catch (error) {
    await database.close();
    throw error;
  }
})();
console.info(
  `Terra server listening on :${config.PORT}; world=${config.WORLD_ID}; max=${config.MAX_PLAYERS}`,
);
let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  try {
    await game.stop();
    process.exitCode = 0;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  }
};
process.on("SIGTERM", () => {
  void stop();
});
process.on("SIGINT", () => {
  void stop();
});
