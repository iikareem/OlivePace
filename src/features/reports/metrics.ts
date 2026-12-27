import {dayStart, localDay, shiftDay, type Entry} from "../workspace/model";
import {minute} from "../focus/clock";

export type Bucket = {ms:number; ids:Set<string>};
type Groups = Map<string,Bucket>;
function add(groups:Groups,key:string,ms:number,id:string){
  const group=groups.get(key)??{ms:0,ids:new Set<string>()};
  group.ms+=ms;group.ids.add(id);groups.set(key,group);
}
export function summarize(history:Entry[],from:string,until:string){
  const start=dayStart(from),end=dayStart(until);
  const days:Groups=new Map(),hours:Groups=new Map(),tasks:Groups=new Map(),categories:Groups=new Map(),activities:Groups=new Map();
  let total=0;
  const entries:Entry[]=[];
  for(const entry of history){
    let used=false;
    for(const interval of entry.intervals){
      let pos=Math.max(start,interval.from);
      const stop=Math.min(end,interval.to);
      if(!(stop>pos))continue;
      used=true;
      const ms=stop-pos;
      total+=ms;
      add(tasks,interval.taskId??"",ms,entry.id);
      add(categories,interval.category??"",ms,entry.id);
      add(activities,entry.activity??"",ms,entry.id);
      while(pos<stop){
        const date=new Date(pos);
        const day=localDay(pos);
        const hourEnd=pos+(60-date.getMinutes())*minute-date.getSeconds()*1000-date.getMilliseconds();
        const next=Math.min(stop,hourEnd,dayStart(shiftDay(day,1)));
        add(days,day,next-pos,entry.id);add(hours,String(date.getHours()),next-pos,entry.id);
        pos=next;
      }
    }
    if(used)entries.push(entry);
  }
  return {total,entries,days,hours,tasks,categories,activities};
}
