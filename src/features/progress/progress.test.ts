import {expect,it} from "vitest";
import { emptyData, goalProgress, habitDone, habitSources, newTask, shiftDay, type Habit } from "../workspace/model";
import {weekFor, scheduled} from "./progress";
it("credits one day for two linked sessions and a manual check",()=>{
  const d=emptyData();
  const day="2026-03-08";
  const habit:Habit={id:"h",title:"Write",target:3,days:[0,1,2],since:day,rest:[],checks:[day]};
  const task={...newTask("Write",day),goals:["g"],habits:[habit.id]};
  const goal={id:"g",title:"Book",milestones:[],due:"",done:false};
  d.tasks=[task];
  const intervals=[{from:0,to:60000,taskId:task.id}];
  d.history=["1","2"].map(id=>({id,mode:"pomodoro",finished:60000,day,intervals,habitIds:habitSources(d.tasks,intervals)}));
  const dates=weekFor(day,"en");
  expect(dates.filter(date=>habitDone(d,habit,date))).toEqual([day]);
  expect(goalProgress(d,goal)).toBe(0);
  habit.checks=[]; d.history.pop();
  expect(habitDone(d,habit,day)).toBe(true);
  task.done=true;
  expect(goalProgress(d,goal)).toBe(1);
  expect(goalProgress(d,{...goal,milestones:[{id:"m",title:"Chapter",done:false}]})).toBe(0);
  expect(scheduled({...habit,rest:[day]},day)).toBe(false);
});
it("keeps seven civil dates across an offset change and respects Arabic week start",()=>{
  expect(weekFor("2026-03-08","ar-EG")[0]).toBe("2026-03-07");
  expect(weekFor("2026-03-10","en")).toHaveLength(7);
  expect(shiftDay("2026-03-08",1)).toBe("2026-03-09");
});
