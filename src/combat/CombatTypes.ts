import type {Vec3} from '../building/BuildingRegistry';
export type DamageType='blunt'|'slashing'|'piercing';
export type HitLocation='head'|'torso'|'limbs';
export interface DamageEvent {
  attackId:string;attackerId:string;targetId:string;weaponId:string;damageType:DamageType;baseDamage:number;
  location:HitLocation;position:Vec3;sourcePosition:Vec3;tick:number;projectile:boolean;knockback:number;
}
export interface DamageResult {applied:boolean;damage:number;blocked:boolean;dodged:boolean;guardBroken:boolean;killed:boolean;event:DamageEvent}
export interface CombatSettings {cameraShake:boolean;floatingNumbers:boolean}
export const defaultCombatSettings:CombatSettings={cameraShake:true,floatingNumbers:true};
export const LOCATION_MULTIPLIERS:Record<HitLocation,number>={head:2,torso:1,limbs:.7};
export const defenseConfig={blockCone:120,blockMultiplier:.2,blockStamina:.75,guardBreak:.85,dodgeCost:22,dodgeDuration:.3,dodgeSpeed:11,dodgeCooldown:1.15,invulnerableStart:.045,invulnerableEnd:.2};
export interface CombatAnimation {phase:'idle'|'windup'|'active'|'recovery'|'drawing'|'release';progress:number;draw:number;blocking:boolean;hit:number;style:'swing'|'thrust'|'bow'}
