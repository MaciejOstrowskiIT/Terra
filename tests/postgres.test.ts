import {it,expect} from "vitest";
import {randomUUID} from "node:crypto";
import {PostgresDatabase} from "../server/Database";
const url=process.env.TEST_DATABASE_URL;
it.skipIf(!url)("migrates PostgreSQL, isolates worlds, rolls back partial economy writes and recovers after reconnect",async()=>{
  let db=new PostgresDatabase(url!);await db.migrate();await db.migrate();
  const world=`db-test-${randomUUID()}`,metadata={version:1,seed:"test-world"};
  try {
    const {token}=await db.guest(),id=(await db.authenticate(token))!;
    expect(id).toBeTruthy();expect(await db.authenticate("forged".repeat(8))).toBeNull();
    const snapshot={version:1 as const,world:{building:"wall",mutations:["tree:depleted"]},players:{[id]:{inventory:{wood:7},jobs:[]}}};
    await db.save(world,metadata,snapshot);
    await expect(db.save(world,metadata,{...snapshot,world:{building:"duplicate"},players:{[randomUUID()]:{inventory:{wood:999}}}})).rejects.toThrow();
    expect(await db.load(world,metadata)).toEqual(snapshot);
    expect(await db.load(`${world}-other`,metadata)).toBeNull();
    await expect(db.load(world,{...metadata,seed:"changed"})).rejects.toThrow(/metadata/);
    await db.lockWorld(world);
    const contender=new PostgresDatabase(url!);
    try{await expect(contender.lockWorld(world)).rejects.toThrow(/already owns/);}finally{await contender.close();}
    await db.close();db=new PostgresDatabase(url!);await db.lockWorld(world);
    expect(await db.authenticate(token)).toBe(id);
    expect(await db.load(world,metadata)).toEqual(snapshot);
  }finally{await db.close();}
},30000);
