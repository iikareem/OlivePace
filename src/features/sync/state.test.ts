import {expect,it} from "vitest";
import {emptyData,newTask} from "../workspace/model";
import {startFocus} from "../focus/actions";
import {acknowledge,enqueue,materialize,reconcile,type Stored} from "./state";

const fresh=():Stored=>({owner:"demo",revision:0,base:emptyData(),queue:[]});
it("keeps operations in order, preserving later changes on acknowledgement",()=>{
  const a=enqueue(fresh(),{daily:50});
  const b=enqueue(a,{daily:90});
  expect(()=>acknowledge(b,b.queue[1]!.id,1)).toThrow();
  const c=acknowledge(b,b.queue[0]!.id,1);
  expect(c.base.daily).toBe(50);
  expect(materialize(c).daily).toBe(90);
  expect(c.queue[0]?.id).toBe(b.queue[1]!.id);
});
it("retains offline edits on unrelated revisions, blocking conflicting clocks and wrong users",()=>{
  const a=enqueue(fresh(),{tasks:[newTask("Study","2026-07-10")]});
  const remote={owner:a.owner,revision:1,record:{...a.base,daily:20},serverMs:0};
  const b=reconcile(a,remote)!;
  expect(materialize(b)).toMatchObject({daily:20,tasks:[{title:"Study"}]});
  expect(()=>reconcile(a,{...remote,owner:"other"})).toThrow();
  const running=enqueue(b,startFocus(b.base,null,1000));
  const second={...remote,revision:2,record:{...b.base,...startFocus(b.base,null,2000)}};
  expect(reconcile(running,second)).toBeNull();
  expect(materialize(running).clock?.started).toBe(1000);
});
it("refuses a stale full restore even when it removes optional fields",()=>{
  const pending=enqueue(fresh(),emptyData(),true);
  expect(reconcile(pending,{owner:"demo",revision:2,record:emptyData(),serverMs:0})).toBeNull();
});
