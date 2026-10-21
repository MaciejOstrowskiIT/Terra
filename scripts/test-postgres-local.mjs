import {mkdir,mkdtemp} from "node:fs/promises";
import {resolve} from "node:path";
import {randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
// Optional local harness. Production and CI use their normal PostgreSQL service.
const {default:EmbeddedPostgres}=await import("embedded-postgres");
const root=resolve(".docker-local");await mkdir(root,{recursive:true});
const databaseDir=await mkdtemp(resolve(root,"stage20-pg-"));
const password=randomBytes(24).toString("hex"),port=25431;
const pg=new EmbeddedPostgres({databaseDir,user:"terra_test",password,port,persistent:true,
  authMethod:"scram-sha-256",onLog:()=>{},onError:()=>{},createPostgresUser:false});
try{
  await pg.initialise();await pg.start();await pg.createDatabase("terra_test");
  const env={...process.env,TEST_DATABASE_URL:`postgresql://terra_test:${password}@127.0.0.1:${port}/terra_test`};
  const child=spawn(process.execPath,["node_modules/vitest/vitest.mjs","run","tests/postgres.test.ts","tests/multiplayer.test.ts"],{env,stdio:"inherit"});
  process.exitCode=await new Promise(resolve=>{child.once("exit",code=>resolve(code??1));child.once("error",()=>resolve(1));});
}finally{await pg.stop();}
