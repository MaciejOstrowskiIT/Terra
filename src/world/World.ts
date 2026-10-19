import * as THREE from 'three/webgpu';
import { ChunkManager } from './ChunkManager';
import { TerrainGenerator } from './TerrainGenerator';
import { Water } from './Water';
import { Sky } from './Sky';
import type { WorldConfig } from './types';

export class World {
  caveTemperature=10;underground=0;private caveFogColor=new THREE.Color('#101b22');
  atmosphere:{cloud:number;fog:number;humidity:number;flash:number}|null=null;
  private weatherFog=new THREE.Fog('#dbe6dd',20,1000);
  readonly chunks: ChunkManager;
  generator: TerrainGenerator;
  private water: Water;
  private sky: Sky;
  constructor(readonly scene: THREE.Scene, readonly config: WorldConfig) {
    this.generator = new TerrainGenerator(config);
    this.chunks = new ChunkManager(scene, config);
    this.water = new Water(scene); this.sky = new Sky(scene);
    this.applyAppearance();
  }
  regenerate(): void { this.generator = new TerrainGenerator(this.config); this.chunks.reset(); this.applyAppearance(); }
  applyAppearance(): void {
    this.chunks.applyAppearance();
    const distance = this.config.chunkSize * this.config.renderDistance;
    this.scene.fog = this.config.fog ? new THREE.Fog('#dbe6dd', distance * 0.62, distance * 0.96) : null;
  }
  update(camera: THREE.Camera,hour=9): void {
    this.chunks.update(camera.position); this.water.update(camera, this.config.seaLevel); this.sky.update(camera,hour,this.atmosphere,this.underground);
    const surfaceWater=this.underground<.01;this.water.mesh.visible=surfaceWater;for(const chunk of this.chunks.chunks.values())chunk.surfaceWaterVisible(surfaceWater);for(const chunk of this.chunks.distantChunks.values())for(const mesh of chunk.mesh.children)mesh.visible=surfaceWater;
    const a=this.atmosphere,distance=this.config.chunkSize*this.config.renderDistance;
    if(this.config.fog||a&&a.fog>.08){const dawn=Math.max(0,Math.cos((hour-6)*Math.PI/12)),mist=a?Math.min(.9,a.fog+a.humidity*dawn*.1*Math.exp(-Math.max(0,camera.position.y-this.config.seaLevel)/180)):0;this.weatherFog.far=Math.max(55,distance*.96*(1-mist*.9));this.weatherFog.near=Math.max(8,this.weatherFog.far*(.64-mist*.5));this.weatherFog.color.copy(this.sky.horizon);this.scene.fog=this.weatherFog;}else this.scene.fog=null;
    if(this.underground>0){this.weatherFog.color.lerp(this.caveFogColor,this.underground);this.weatherFog.near=5;this.weatherFog.far=180-this.underground*65;this.scene.fog=this.weatherFog;}
  }
  dispose(): void { this.chunks.dispose(); this.water.dispose(); this.sky.dispose(); }
}
