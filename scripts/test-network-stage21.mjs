import { execFileSync, spawn } from "node:child_process";
const name = `terra-stage21-validation-${process.pid}`;
const run = (args) =>
  execFileSync("docker", args, { encoding: "utf8", windowsHide: true }).trim();
let created = false;
try {
  execFileSync(process.execPath, ["scripts/build-server.mjs"], {
    stdio: "inherit",
  });
  run([
    "run",
    "--detach",
    "--rm",
    "--name",
    name,
    "--publish",
    "127.0.0.1::5432",
    "--env",
    "POSTGRES_DB=terra_test",
    "--env",
    "POSTGRES_USER=terra_test",
    "--env",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:17-alpine",
  ]);
  created = true;
  for (let i = 0; i < 60; i++) {
    try {
      run(["exec", name, "pg_isready", "-U", "terra_test", "-d", "terra_test"]);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
      if (i === 59) throw Error("Test PostgreSQL startup timed out");
    }
  }
  const port = JSON.parse(
    run(["inspect", "--format", "{{json .NetworkSettings.Ports}}", name]),
  )["5432/tcp"][0].HostPort;
  const child = spawn(
    process.execPath,
    [
      "node_modules/vitest/vitest.mjs",
      "run",
      ...(process.argv.length > 2
        ? process.argv.slice(2)
        : [
            "tests/network-stage21.test.ts",
            "tests/network-stage21-integration.test.ts",
            "tests/multiplayer.test.ts",
            "tests/postgres.test.ts",
          ]),
    ],
    {
      env: {
        ...process.env,
        TEST_DATABASE_URL: `postgresql://terra_test@127.0.0.1:${port}/terra_test`,
      },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  process.exitCode = await new Promise((resolve, reject) => {
    child.once("exit", (code) => resolve(code ?? 1));
    child.once("error", reject);
  });
} finally {
  if (created) run(["stop", name]);
}
