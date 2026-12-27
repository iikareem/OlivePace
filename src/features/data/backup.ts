import {z} from "zod";
import {pauseClock} from "../focus/clock";
import type {Data} from "../workspace/model";
import {dataSchema} from "./schema";

const backup=z.strictObject({version:z.literal(1),data:dataSchema});
export function encodeBackup(data:Data,now=Date.now()) {
  const record={...data,notifications:false,clock:data.clock?pauseClock(data.clock,now):null};
  return JSON.stringify({version:1,data:record});
}

// IDs are relative to the workspace. The server assigns the verified owner.
export function decodeBackup(raw:string):Data {
  const {data}=backup.parse(JSON.parse(raw));
  const ids=new Map<string,string>();
  function mapId(id:string) {
    if(z.uuid().safeParse(id).success)return id;
    if(!ids.has(id))ids.set(id,crypto.randomUUID());
    return ids.get(id)!;
  }
  for(const list of [data.tasks,data.habits,data.goals,data.goals.flatMap(g=>g.milestones),data.inbox,data.blocks,data.profiles,data.history]){
    for(const item of list)item.id=mapId(item.id);
  }
  for(const task of data.tasks){
    if(task.parent)task.parent=mapId(task.parent);
    if(task.template)task.template=mapId(task.template);
    if(task.habits)task.habits=task.habits.map(mapId);
    if(task.goals)task.goals=task.goals.map(mapId);
  }
  for(const entry of data.history)if(entry.habitIds)entry.habitIds=entry.habitIds.map(mapId);
  for(const block of data.blocks)if(block.taskId)block.taskId=mapId(block.taskId);
  for(const session of [...data.history,...(data.clock?[data.clock]:[])]) {
    session.id=mapId(session.id);
    for(const span of session.intervals)if(span.taskId)span.taskId=mapId(span.taskId);
  }
  if(data.clock){
    data.clock.since=null;
    if(data.clock.taskId)data.clock.taskId=mapId(data.clock.taskId);
  }
  if(data.selected)data.selected=mapId(data.selected);
  data.notifications=false;
  return data;
}

function csvField(value:unknown) {
  const str=String(value??"");
  const safe=/^\s*[=+@-]|^[\t\r\n]/.test(str)?"'"+str:str;
  return '"'+safe.replaceAll('"','""')+'"';
}
export function historyCsv(data:Data) {
  const names=new Map(data.tasks.map(item=>[item.id,item.title]));
  const lines=["session,mode,start_utc,end_utc,active_seconds,task,task_category,activity_category,rating,note"];
  for(const entry of data.history)for(const span of entry.intervals)lines.push([
    entry.id,entry.mode,new Date(span.from).toISOString(),new Date(span.to).toISOString(),
    (span.to-span.from)/1000,names.get(span.taskId??""),span.category,entry.activity,entry.rating,entry.note,
  ].map(csvField).join(","));
  return "\ufeff"+lines.join("\r\n");
}

export function download(filename:string,content:string) {
  const blob=new Blob([content],{type:filename.endsWith(".csv")?"text/csv;charset=utf-8":"application/json"});
  const link=document.createElement("a");
  link.download=filename;link.href=URL.createObjectURL(blob);link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
