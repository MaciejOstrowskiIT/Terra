import './style.css';
import { Engine } from './core/Engine';
import {initializeMods} from './mods/ModBootstrap';

let engine: Engine | undefined;
async function start():Promise<void>{
  await initializeMods();
  engine = new Engine();
  await engine.start();
}
start().catch((error: unknown) => {
  console.error(error);
  engine?.dispose();
  const loading = document.getElementById('loading')!;
  loading.classList.remove('hidden');
  loading.removeAttribute('aria-hidden');
  loading.replaceChildren();
  const title = document.createElement('h2'); title.textContent = 'Unable to initialize Terra';
  const message = document.createElement('p'); message.textContent = String(error);
  const reload = document.createElement('a'); reload.href = location.href; reload.textContent = 'Reload Terra →';
  const retry = document.createElement('a'); retry.href = `${location.pathname}?seed=${encodeURIComponent(new URLSearchParams(location.search).get('seed') || 'alpine-2408')}&renderer=webgl`;
  retry.textContent = 'Try WebGL 2 fallback →'; loading.append(title, message, reload, retry);
});
