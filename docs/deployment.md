# Deploy: GitHub Actions → Proxmox VM → Cloudflare Tunnel

The build runs on a GitHub-hosted Linux runner. A self-hosted runner on your Docker VM deploys the resulting GHCR image by **immutable digest**. Cloudflare Tunnel exposes the app over HTTPS. No SSH deployment credentials, inbound router ports, Node.js installation on the VM or server-side game database are needed.

```text
push master
  → GitHub-hosted runner: npm ci + production build inside Docker
  → ghcr.io/<owner>/<repository>:sha-<commit>
  → self-hosted runner [linux, x64, terra-deploy]
  → Docker Compose app@sha256:<digest> + healthcheck
  → cloudflared → Cloudflare HTTPS → browser
```

Tests are not executed by this workflow. `npm run build` performs TypeScript compilation checks and the Vite production build.

## Files

| File                            | Purpose                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| `Dockerfile`                    | Multi-stage Node 24 build, static unprivileged NGINX runtime                                   |
| `compose.yaml`                  | App, healthcheck, resource/log limits, optional `tunnel` profile                               |
| `deploy/nginx.conf`             | Compression, correct asset MIME types, HTML revalidation, hashed asset caching                 |
| `.github/workflows/deploy.yaml` | Publish on `master`, then deploy on the VM                                                     |
| `deploy/deploy.sh`              | Pull before replacing containers, wait for health, restore previous image on failed deployment |
| `deploy/production.env.example` | Host-side deployment settings, outside the Actions checkout                                    |

## 1. Prepare the Proxmox guest once

Use a **Linux x86-64 VM**, e.g. Ubuntu/Debian, with Docker Engine and the Docker Compose plugin installed. The deployment user needs Docker access, Bash and `flock` (from util-linux). Compose 2.24+ is recommended. Run the GitHub runner as a regular service account on this VM, separate from the Proxmox hypervisor.

Create the deployment directory **as the same account that runs the runner**:

```bash
sudo install -d -m 750 -o "$USER" -g "$(id -gn)" /opt/terra
cp deploy/production.env.example /opt/terra/.env
chmod 600 /opt/terra/.env
```

Copy the example from this repository, or create the same values directly on the VM. `/opt/terra/.env` must exist before the first deployment. Keep `APP_IMAGE` unset there: the workflow provides it for each release.

The HTTP listener is bound to **127.0.0.1:8080** by default. Containers run without extra Linux capabilities, with read-only root filesystems, bounded resources and rotated logs. The app image contains the compiled site and NGINX, not the development server or node_modules. NGINX writes runtime state only into a small `/tmp` tmpfs.

## 2. Connect Cloudflare Tunnel

Choose one of these two setups.

### Bundled tunnel container

The production env example enables `COMPOSE_PROFILES=tunnel`. In Cloudflare, create a remotely managed tunnel and save **only its token** in:

```text
/opt/terra/secrets/cloudflare-tunnel-token
```

Keep the secret off GitHub. Give the directory owner-only access and make the file readable by the cloudflared container's UID **65532**:

```bash
install -d -m 700 /opt/terra/secrets
# Create/paste the token using an editor, without printing it to logs.
sudo chown 65532:65532 /opt/terra/secrets/cloudflare-tunnel-token
sudo chmod 600 /opt/terra/secrets/cloudflare-tunnel-token
```

Compose mounts the file as a secret; cloudflared reads it with `--token-file`, a supported option for remotely managed tunnels. [Cloudflare documentation](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/run-parameters/#token-file)

In the tunnel's **published application route / public hostname**, set:

| Field           | Value                                          |
| --------------- | ---------------------------------------------- |
| Public hostname | Your chosen hostname, e.g. `terra.example.com` |
| Service type    | HTTP                                           |
| Service URL     | **`app:8080`**                                 |

`app` is the Docker Compose DNS name. Do not use `localhost` for this container-to-container route. HTTPS terminates at Cloudflare; the HTTP origin is inside the Docker network. Pin `CLOUDFLARED_IMAGE` to an approved version/digest in the host env if you want to control tunnel updates separately; the default uses the current published image on each pull.

### Existing cloudflared service on the same VM

Set `COMPOSE_PROFILES=` in `/opt/terra/.env`. Route the existing tunnel to **`http://127.0.0.1:8080`**. No new tunnel token/file is needed. If your connector runs on another VM, bind `BIND_ADDRESS` to the app VM's private LAN address and use that address in the origin URL instead.

Use the public HTTPS hostname for playing: this supplies the secure browser context for WebGPU. Leave HTML uncached at Cloudflare, or respect the origin's `Cache-Control`; `/assets/` files are content-hashed and can be cached. Do not enable Rocket Loader or HTML/JS rewriting on this app's hostname. Saves remain browser-local and origin-specific, so the deployed hostname has its own IndexedDB storage.

## 3. Register the GitHub Actions runner

In your GitHub repository, open **Settings → Actions → Runners → New self-hosted runner**, choose **Linux / x64**, and follow the commands GitHub generates. Add the custom label **`terra-deploy`**, then install/start the runner as a service using the generated runner's service instructions. Use an up-to-date runner that supports Node 24 actions. [GitHub runner setup](https://docs.github.com/en/actions/hosting-your-own-runners/managing-self-hosted-runners/adding-self-hosted-runners)

Only deployment on `master` uses this runner; Docker builds run on GitHub infrastructure. Do not attach unrelated untrusted PR workflows to this production runner. The Docker account can manage the VM's containers, which is why this is a dedicated guest.

In repository settings:

- **Actions → General:** allow the GitHub/Docker actions used by the workflow and package publishing.
- **Environments:** use an environment named **`production`**, restricted to `master`. Leave required reviewers disabled for fully automatic deployment.
- Optional Actions/environment variable **`TERRA_DEPLOY_DIR`** changes `/opt/terra` to another pre-created directory. Update the token's absolute path in the host env as well.
- No GHCR PAT or Cloudflare token is required in GitHub Secrets. The workflow's temporary `GITHUB_TOKEN` publishes/pulls the repository's package; registry credentials on the VM are isolated into the job's temporary Docker configuration and logged out after the job.

The image package is `ghcr.io/<lowercase owner>/<lowercase repository>`. If an existing private package is reused, grant this repository Actions access to that package. A package first published by this workflow is associated with the source repository by its image label. [GitHub package publishing](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry)

## 4. Push this folder to GitHub

This workspace currently has no `.git` directory or remote. After creating an empty repository, run from the project directory, replacing the URL:

```bash
git init -b master
git add .
git commit -m "Add Terra with Docker Compose and Proxmox deployment"
git remote add origin https://github.com/YOUR_OWNER/YOUR_REPOSITORY.git
git push -u origin master
```

The first push starts **Build and deploy Terra**. Future pushes to `master` publish and deploy automatically. The workflow also has a manual **Run workflow** button on `master`. Jobs are serialized so a new push cannot cancel Compose halfway through a replacement. `.env`, secret directories, node_modules, local caches and dist are excluded from Git; the Docker build context is an explicit allow-list.

## Deploy behavior and rollback

The deployment script copies Compose into `/opt/terra`, validates configuration and pulls all enabled services **before** changing the running application. It waits up to 120 seconds for application health. On success it records `current-image`, `previous-image`, the previous Compose definition and `releases.log`. On failure it returns a failed Actions result and attempts to restore the previous application image/configuration without pulling another version. A first deployment has no previous version to restore.

There may be a short interruption while the single app container is replaced; this is not a zero-downtime multi-replica setup. Application health checks do not verify the public Cloudflare route or credentials. Cloudflared's own external connectivity should also be visible as healthy in the Cloudflare dashboard.

For an intentional rollback through GitHub Actions, re-run **all jobs** of the workflow run for the desired earlier commit. That rebuilds that commit and deploys its resulting digest. To restore the exact previous digest directly on the VM, use a Docker login with package read access if the registry authentication from the job has expired:

```bash
cd /opt/terra
export APP_IMAGE="$(cat previous-image)"
docker compose --env-file .env -f compose.previous.yaml up -d --no-build --pull never --wait --wait-timeout 120
```

Old images are deliberately not pruned automatically, so the previous image remains available for rollback. The `current-image`/release log describes Actions deployments; update operational records if you use the direct rollback command.

## Local Docker usage

```bash
cp .env.example .env
docker compose up -d --build
# http://localhost:8080
docker compose logs -f app
docker compose down
```

This serves the production build. Keep `npm run dev` for HMR development. The local tunnel profile is disabled by default.

Compose configuration was validated locally. Docker CLI/Compose are installed on this workstation, but its Docker daemon is not running, so no local container build/start or live Proxmox/GitHub deployment was performed here. No game tests were added or run for this change.
