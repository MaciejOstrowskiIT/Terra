import {defaultConfig,type WorldConfig} from './types';
export const generationKeys=['chunkSize','resolution','heightScale','seaLevel','frequency','amplitude','lacunarity','persistence','vegetationDensity'] as const;
export type GenerationParameters=Pick<WorldConfig,typeof generationKeys[number]>;
export interface WorldGenerationMetadata {version:1|2;parameters:GenerationParameters}
export function generationMetadata(config:WorldConfig=defaultConfig,version:1|2=config.generatorVersion??2):WorldGenerationMetadata {
  const parameters={} as GenerationParameters;for(const key of generationKeys)parameters[key]=config[key];return {version,parameters};
}
export function readGenerationMetadata(raw:unknown):WorldGenerationMetadata {
  const value=raw as WorldGenerationMetadata;if(!value||![1,2].includes(value.version)||!value.parameters)throw new Error('World generator metadata is missing or unsupported. The saved world has not been changed.');
  const limits:Record<typeof generationKeys[number],[number,number]>={chunkSize:[64,256],resolution:[16,128],heightScale:[50,500],seaLevel:[-100,150],frequency:[.0001,.01],amplitude:[.1,3],lacunarity:[1,4],persistence:[.1,.9],vegetationDensity:[0,3]};
  for(const key of generationKeys){const n=value.parameters[key],[min,max]=limits[key];if(!Number.isFinite(n)||n<min||n>max)throw new Error('Invalid saved terrain parameters. Refusing to regenerate this world.');}
  if(![64,128,256].includes(value.parameters.chunkSize)||!Number.isInteger(value.parameters.resolution))throw new Error('Unsupported saved terrain grid.');
  return generationMetadata({...defaultConfig,...value.parameters},value.version);
}
export function applyGenerationMetadata(config:WorldConfig,metadata:WorldGenerationMetadata):void{Object.assign(config,metadata.parameters,{generatorVersion:metadata.version});}
