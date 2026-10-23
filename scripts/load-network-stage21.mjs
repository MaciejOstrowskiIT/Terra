import { execFileSync, spawn } from "node:child_process";
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.join("=")];
  }),
);
const name = `terra-stage21-load-${process.pid}`,
  run = (args) =>
    execFileSync("docker", args, {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
let created = false;
try {
  execFileSync(process.execPath, ["scripts/build-network-load.mjs"], {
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
    "POSTGRES_DB=terra_load",
    "--env",
    "POSTGRES_USER=terra_load",
    "--env",
    "POSTGRES_HOST_AUTH_METHOD=trust",
    "postgres:17-alpine",
  ]);
  created = true;
  for (let i = 0; i < 60; i++) {
    try {
      run(["exec", name, "pg_isready", "-U", "terra_load", "-d", "terra_load"]);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
      if (i === 59) throw Error("Load PostgreSQL startup timed out");
    }
  }
  const port = JSON.parse(
    run(["inspect", "--format", "{{json .NetworkSettings.Ports}}", name]),
  )["5432/tcp"][0].HostPort;
  for (const scenario of (
    args.scenarios || "clustered,spread,base,moving"
  ).split(",")) {
    const child = spawn(
      process.execPath,
      [
        "scripts/network-load.mjs",
        "--spawn=.docker-local/stage21-load-server/index.mjs",
        `--scenario=${scenario}`,
        `--seconds=${args.seconds || 20}`,
        `--counts=${args.counts || "2,4,8"}`,
        `--world=stage21-${scenario}`,
        "--warmup=5",
        `--output=.docker-local/stage21-pg-${scenario}.json`,
      ],
      {
        env: {
          ...process.env,
          DATABASE_URL: `postgresql://terra_load@127.0.0.1:${port}/terra_load`,
        },
        stdio: "inherit",
        windowsHide: true,
      },
    );
    const code = await new Promise((resolve, reject) => {
      child.once("exit", (code) => resolve(code ?? 1));
      child.once("error", reject);
    });
    if (code !== 0) throw Error(`Load scenario ${scenario} failed`);
  }
} finally {
  if (created) run(["stop", name]);
}
