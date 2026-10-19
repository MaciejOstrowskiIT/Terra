export const conditions=['Clear','Partly Cloudy','Overcast','Light Rain','Heavy Rain','Thunderstorm','Light Snow','Blizzard','Fog'] as const;
export type WeatherCondition=typeof conditions[number];
export type PrecipitationType='none'|'rain'|'snow'|'mixed';
export type WeatherQuality='low'|'medium'|'high'|'ultra';
export interface WeatherSample {condition:WeatherCondition;precipitationType:PrecipitationType;cloud:number;precipitation:number;snow:number;windX:number;windZ:number;windSpeed:number;temperatureOffset:number;temperature:number;humidity:number;fog:number;lightning:number;region:string}
export interface WeatherSettings {quality:WeatherQuality;rendering:boolean;reducedFlashes:boolean;volume:number;muted:boolean;intensity:number}
export interface WeatherSave {version:1;time:number;settings:WeatherSettings}
export const defaultWeatherSettings:WeatherSettings={quality:'medium',rendering:true,reducedFlashes:false,volume:.7,muted:false,intensity:1};
export const weatherPresets={low:{particles:220,clouds:12,surfaces:.35,puddles:0,wind:.35},medium:{particles:650,clouds:24,surfaces:.8,puddles:0,wind:.7},high:{particles:1300,clouds:40,surfaces:1,puddles:1,wind:1},ultra:{particles:2000,clouds:56,surfaces:1,puddles:1,wind:1}} as const;
export interface WeatherDefinition {cloud:number;precipitation:number;wind:number;temperatureOffset:number;humidity:number;fog:number;lightning:number}
export const weatherDefinitions:Record<WeatherCondition,WeatherDefinition>={
  Clear:{cloud:.08,precipitation:0,wind:2,temperatureOffset:1,humidity:.35,fog:.02,lightning:0},
  'Partly Cloudy':{cloud:.4,precipitation:0,wind:4,temperatureOffset:0,humidity:.5,fog:.05,lightning:0},
  Overcast:{cloud:.78,precipitation:0,wind:5,temperatureOffset:-2,humidity:.7,fog:.12,lightning:0},
  'Light Rain':{cloud:.8,precipitation:.3,wind:5,temperatureOffset:-3,humidity:.86,fog:.16,lightning:0},
  'Heavy Rain':{cloud:.95,precipitation:.8,wind:10,temperatureOffset:-5,humidity:.95,fog:.32,lightning:0},
  Thunderstorm:{cloud:1,precipitation:1,wind:17,temperatureOffset:-6,humidity:1,fog:.43,lightning:.7},
  'Light Snow':{cloud:.8,precipitation:.35,wind:4,temperatureOffset:-4,humidity:.85,fog:.26,lightning:0},
  Blizzard:{cloud:1,precipitation:1,wind:19,temperatureOffset:-9,humidity:.95,fog:.75,lightning:0},
  Fog:{cloud:.5,precipitation:0,wind:1,temperatureOffset:-1,humidity:.98,fog:.85,lightning:0}
};
export interface WeatherOverride {condition:WeatherCondition|'Automatic';precipitation:number;wind:number;direction:number;cloud:number;snow:number;speed:number}
export const emptyWeatherOverride=():WeatherOverride=>({condition:'Automatic',precipitation:-1,wind:-1,direction:-1,cloud:-1,snow:-1,speed:1});
export const clamp01=(n:number)=>Math.max(0,Math.min(1,n));
export function conditionFor(s:Pick<WeatherSample,'precipitation'|'snow'|'windSpeed'|'lightning'|'fog'|'cloud'>):WeatherCondition {if(s.precipitation>.08)return s.snow>.5?(s.windSpeed>12&&s.precipitation>.65?'Blizzard':'Light Snow'):s.lightning>.12?'Thunderstorm':s.precipitation>.62?'Heavy Rain':'Light Rain';return s.fog>.55?'Fog':s.cloud>.68?'Overcast':s.cloud>.22?'Partly Cloudy':'Clear';}

export function precipitationType(s:Pick<WeatherSample,'precipitation'|'snow'>):PrecipitationType{return s.precipitation<.01?'none':s.snow>.95?'snow':s.snow<.05?'rain':'mixed';}
