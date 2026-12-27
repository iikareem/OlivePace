import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {afterAll,beforeAll,expect,it} from "vitest";
import {finishFocus,startFocus} from "../../src/features/focus/actions";
import {pauseClock,resumeClock,minute,readClock,totalTime} from "../../src/features/focus/clock";
import {decodeBackup,encodeBackup} from "../../src/features/data/backup";
import {emptyData,newTask} from "../../src/features/workspace/model";

const db=new PGlite();
const a="11000000-0000-4000-8000-000000000001";
const b="22000000-0000-4000-8000-000000000002";
const install=(file:string)=>db.exec(readFileSync("supabase/migrations/"+file+".sql","utf8"));
async function impersonate(owner:string) {
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
}

beforeAll(async()=>{
  // Disposable database fixture supplies the Auth schema, never a login endpoint.
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `);
  await install("0001_identity");
  await install("0002_workspace");
  await install("0003_account");
},30000);
afterAll(async()=>db.close());

it("creates exactly one profile per confirmed ID and denies anonymous or cross-account access", async()=>{
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now()),($2,null)",[a,b]);
  expect((await db.query("select user_id from profiles where user_id in ($1,$2)",[a,b])).rows).toEqual([{user_id:a}]);
  await db.query("update auth.users set email_confirmed_at=now() where id in ($1,$2)",[a,b]);
  await db.query("update auth.users set email_confirmed_at=now() where id in ($1,$2)",[a,b]);
  expect((await db.query("select user_id from profiles where user_id in ($1,$2)",[a,b])).rows).toHaveLength(2);
  await db.exec("set role anon");
  await expect(db.query("select * from profiles")).rejects.toThrow();
  await expect(db.query("select public.olive_read()")).rejects.toThrow();
  await db.exec("set role authenticated");
  await impersonate(a);
  expect((await db.query("select user_id from profiles")).rows).toEqual([{user_id:a}]);
  await expect(db.query("update profiles set theme='dark'")).rejects.toThrow();
});

async function save(owner:string,rev:number,op:string,payload:unknown) {
  const result=await db.query<{value:{status:string;revision:number}}>(
    "select public.olive_commit($1,$2,$3,$4::jsonb) as value",[owner,rev,op,JSON.stringify(payload)]);
  return result.rows[0]!.value;
}
async function read() {
  return (await db.query<{value:{owner:string; revision:number; record:ReturnType<typeof emptyData>|null}}>(
    "select public.olive_read() as value")).rows[0]!.value;
}

async function newOwner() {
  const owner=crypto.randomUUID();
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1,now())",[owner]);
  await db.exec("set role authenticated");
  await impersonate(owner);
  return owner;
}
it("saves an owner-scoped workspace once and rejects stale writes and links",async()=>{
  const b=await newOwner(),a=await newOwner();
  const initial=emptyData();
  const task=newTask("Synthetic task","2026-05-10");
  initial.tasks=[task];
  const op=crypto.randomUUID();
  await expect(save(b,0,op,initial)).rejects.toThrow();
  expect(await save(a,0,op,initial)).toMatchObject({status:"ok",revision:1});
  expect(await save(a,0,op,initial)).toMatchObject({status:"replay",revision:1});
  expect(await save(a,0,crypto.randomUUID(),emptyData())).toMatchObject({status:"conflict"});
  expect((await read()).record?.tasks[0]).toEqual(task);
  await impersonate(b);
  expect(await read()).toMatchObject({owner:b,revision:0,record:null});
  const other=emptyData();
  other.tasks=[{...newTask("Child","2026-05-10"),parent:task.id}];
  await expect(save(b,0,crypto.randomUUID(),other)).rejects.toThrow();
  expect((await read()).revision).toBe(0);
  await expect(db.query("select * from olivepace.tasks")).rejects.toThrow();
  await impersonate(a);
});

it("serializes racing starts, a remote pause, resume, break, retry and linked habit sources",async()=>{
  const owner=await newOwner();
  const day="2026-05-10",t=+new Date(day+"T09:00:00");
  const base=emptyData();
  const habitId=crypto.randomUUID();
  base.habits=[{id:habitId,title:"Practice",days:[0,1,2],target:2,checks:[day],rest:[],since:day}];
  const task={...newTask("Portfolio",day),habits:[habitId]};
  base.tasks=[task];
  const one={...base,...startFocus(base,task.id,t)};
  const two={...base,...startFocus(base,task.id,t)};
  const starts=await Promise.all([one,two].map(d=>save(owner,0,crypto.randomUUID(),d)));
  expect(starts.map(r=>r.status).sort()).toEqual(["conflict","ok"]);
  const phone=(await read()).record!;
  expect(phone.clock!.id).toBe((starts[0]!.status==="ok"?one:two).clock!.id);
  phone.clock=pauseClock(phone.clock!,t+10*minute);
  await save(owner,1,crypto.randomUUID(),phone);
  const desktop=(await read()).record!;
  expect(readClock(desktop.clock!,t+15*minute).remaining).toBe(15*minute);
  desktop.clock=resumeClock(desktop.clock!,t+15*minute);
  await save(owner,2,crypto.randomUUID(),desktop);
  Object.assign(desktop,finishFocus(desktop,t+30*minute,true));
  const op=crypto.randomUUID();
  expect(await save(owner,3,op,desktop)).toMatchObject({status:"ok",revision:4});
  expect(await save(owner,3,op,desktop)).toMatchObject({status:"replay",revision:4});
  const final=(await read()).record!;
  expect(final.history).toHaveLength(1);
  expect(totalTime(final.history[0]!.intervals)).toBe(25*minute);
  expect(final.clock!.phase).toBe("break");
  expect(final.tasks[0]!.done).toBe(false);
  const duplicate={...final.history[0]!,id:crypto.randomUUID()};
  await expect(save(owner,4,crypto.randomUUID(),{...final,history:[...final.history,duplicate]})).rejects.toThrow("Overlapping");
  expect((await read()).revision).toBe(4);
  Object.assign(final,finishFocus(final,t+35*minute));
  Object.assign(final,startFocus(final,task.id,t+35*minute));
  Object.assign(final,finishFocus(final,t+36*minute));
  await save(owner,4,crypto.randomUUID(),final);
  await db.exec("reset role");
  const counts=await db.query("select manual,count(*)::int sources from olivepace.habit_checkins join olivepace.habit_sources using(user_id,habit_id,local_date) where user_id=$1 group by manual",[owner]);
  expect(counts.rows).toEqual([{manual:true,sources:2}]);
});

it("restores data to the current owner once and deletes only a confirmed account", async()=>{
  const del=(owner:string,confirmation:string)=>db.query("select public.olive_delete_account($1,$2) as deleted",[owner,confirmation]);
  const first=await newOwner();
  const before=emptyData();
  before.tasks=[newTask("Fixture","2026-05-10")];
  await save(first,0,crypto.randomUUID(),before);
  const next=await newOwner();
  const restored=decodeBackup(encodeBackup(before));
  await save(next,0,crypto.randomUUID(),restored);
  await save(next,1,crypto.randomUUID(),restored);
  expect((await read()).record?.tasks).toEqual(before.tasks);
  await expect(del(first,"OlivePace")).rejects.toThrow();
  await expect(del(next,"")).rejects.toThrow();
  await db.exec("set role anon");
  await expect(del(next,"OlivePace")).rejects.toThrow();
  await db.exec("set role authenticated");
  expect((await del(next,"OlivePace")).rows).toEqual([{deleted:true}]);
  await expect(read()).rejects.toThrow();
  await impersonate(first);
  expect((await read()).record).toEqual(before);
  await db.exec("reset role");
  for(const table of ["auth.users","public.profiles","olivepace.tasks","olivepace.preferences","olivepace.sync_operations"]){
    const col=table==="auth.users"?"id":"user_id";
    expect((await db.query("select 1 from "+table+" where "+col+"=$1",[next])).rows).toHaveLength(0);
  }
});
