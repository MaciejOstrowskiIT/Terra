import {saveGraphicsPreferences,type AdaptiveResolution} from '../core/AdaptiveResolution';
import GUI from 'lil-gui';
import type { WorldConfig } from '../world/types';
import type { CameraController } from '../core/CameraController';

export class DebugPanel {
  readonly gui: GUI;
  private seedDraft: { seed: string };
  constructor(container: HTMLElement, config: WorldConfig, camera: CameraController, regenerate: () => void, appearance: () => void, streaming: () => void,quality?:AdaptiveResolution) {
    this.gui = new GUI({ container, title: 'World parameters', width: 280 });
    this.seedDraft = { seed: config.seed };
    const world = this.gui.addFolder('Generation');
    world.add(this.seedDraft, 'seed').name('World seed').listen();
    world.add(config,'generatorVersion').name('Saved generator version').listen().disable();
    world.add({ regenerate: () => { config.seed = this.seedDraft.seed; regenerate(); } }, 'regenerate').name('Load / create seed');
    world.add(config, 'heightScale', 50, 420, 5).name('Height multiplier').listen().disable();
    world.add(config, 'seaLevel', -70, 100, 1).name('Sea level').listen().disable();
    world.add(config, 'frequency', 0.0003, 0.004, 0.0001).name('Noise frequency').listen().disable();
    const noise = world.addFolder('fBM');
    noise.add(config, 'amplitude', 0.3, 2, 0.05).listen().disable();
    noise.add(config, 'lacunarity', 1.5, 3, 0.05).listen().disable();
    noise.add(config, 'persistence', 0.2, 0.75, 0.01).listen().disable();
    noise.close();
    const rendering = this.gui.addFolder('Rendering');
    rendering.add(config, 'chunkSize', [64, 128, 256]).name('Chunk size').listen().disable();
    rendering.add(config, 'resolution', [32, 64, 96]).name('Terrain segments').listen().disable();
    const streamGraphics=()=>{saveGraphicsPreferences(config);streaming();};
    rendering.add(config, 'renderDistance', 2, 16, 1).name('Render distance').listen().onFinishChange(streamGraphics);
    rendering.add(config, 'detailDistance', 2, 6, 1).name('Full detail distance').listen().onFinishChange(streamGraphics);
    rendering.add(config,'adaptiveQuality').name('Auto render scale').listen().onChange(()=>saveGraphicsPreferences(config));
    rendering.add(config,'targetFPS',[30,45,60]).name('Target FPS').listen().onChange(()=>saveGraphicsPreferences(config));
    rendering.add(config,'renderScale',.5,1,.05).name('Max render scale').listen().onFinishChange(()=>saveGraphicsPreferences(config));
    if(quality){rendering.add(quality.diagnostics,'scale').name('Current scale').listen().disable();rendering.add(quality.diagnostics,'frameTime').name('Recent frame time').listen().disable();}
    rendering.add({balanced:()=>{config.renderDistance=8;config.detailDistance=3;config.adaptiveQuality=true;config.targetFPS=60;config.renderScale=1;streamGraphics();}},'balanced').name('Balanced long view');
    rendering.add(config, 'vegetationDensity', 0, 2, 0.1).name('Vegetation density').listen().disable();
    rendering.add(config, 'wireframe').name('Wireframe').onChange(appearance);
    rendering.add(config, 'fog').name('Atmospheric fog').onChange(appearance);
    const flight = this.gui.addFolder('Camera');
    flight.add(camera, 'speed', 5, 800, 1).name('Flight speed').listen();
    flight.add(camera, 'acceleration', 1, 20, 0.5).name('Acceleration');
    flight.close();
  }
  setSeed(seed: string): void { this.seedDraft.seed = seed; }
  dispose(): void { this.gui.destroy(); }
}
