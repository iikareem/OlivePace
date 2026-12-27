import {minute,totalTime} from "../focus/clock";
import {goalProgress,localDay,shiftDay,type Data} from "../workspace/model";
import {weekFor} from "../progress/progress";

export const rewardRules={
  minute:1,task:10,habit:10,weeklyHabit:30,milestone:50,goal:100,review:20,
  level:500,coins:10,
};
export const items = [
  {id:"clay",color:"#b75a3d",cost:10,en:"Terracotta pot",ar:"قصريّة فخّار"},
  {id:"ocean",color:"#377a96",cost:20,en:"Sea blue pot",ar:"قصريّة زرقا"},
  {id:"gold",color:"#c48b29",cost:30,en:"Golden pot",ar:"قصريّة دهبي"},
];

export function rewardsFor(data:Data, rules=rewardRules) {
  const days=new Set<string>();
  const sessions=Array.from(new Map(data.history.map(s=>[s.id,s])).values());
  let active=0,best=0;
  for(const entry of sessions){
    const duration=totalTime(entry.intervals);
    active+=duration;
    best=Math.max(best,duration);
    for(const span of entry.intervals) {
      let day=localDay(span.from);
      while(day<=localDay(span.to-1)){days.add(day);day=shiftDay(day,1);}
    }
  }
  const tasks=data.tasks.filter(t=>t.done);
  tasks.forEach(task=>{if(task.completed)days.add(task.completed);});
  let checkins=0,weeks=0;
  for (const habit of data.habits) {
    const dates=new Set([...habit.checks,...sessions.filter(s=>s.habitIds?.includes(habit.id)).map(s=>s.day)]);
    checkins+=dates.size;
    const totals=new Map<string,number>();
    for(const date of dates) {
      days.add(date);
      const week=weekFor(date,data.weekLocale??"en")[0]!;
      totals.set(week,(totals.get(week)??0)+1);
    }
    weeks+=[...totals.values()].filter(n=>n>=habit.target).length;
  }
  const milestones=data.goals.flatMap(g=>g.milestones.filter(m=>m.done)).length;
  const goals=data.goals.filter(g=>goalProgress(data,g)===1).length;
  const reviews=Object.keys(data.reviews).filter(k=>k.startsWith("week-") && !k.endsWith("-next") && data.reviews[k]?.trim()).length;
  const minutes=Math.floor(active/minute);
  const xp=minutes*rules.minute+tasks.length*rules.task+checkins*rules.habit+weeks*rules.weeklyHabit+
    milestones*rules.milestone+goals*rules.goal+reviews*rules.review;
  const level=1+Math.floor(xp/rules.level);
  const coins=Math.max(0,(level-1)*rules.coins-items.reduce((sum,i)=>sum+(data.inventory.includes(i.id)?i.cost:0),0));
  let streak=0,run=0,previous="";
  for(const date of [...days].sort()){
    run=previous && date===shiftDay(previous,1)?run+1:1;
    previous=date;streak=Math.max(streak,run);
  }
  return {xp,level,coins,minutes,streak,best:Math.floor(best/minute),checkins,goals,weeks};
}

export function purchase(data:Data,id:string): Partial<Data>{
  const item=items.find(i=>i.id===id);
  if(!item || data.inventory.includes(id) || item.cost>rewardsFor(data).coins)return {};
  return {inventory:[...data.inventory,id],pot:id};
}
