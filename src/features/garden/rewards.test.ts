import {expect,it} from "vitest";
import {emptyData,newTask} from "../workspace/model";
import {minute} from "../focus/clock";
import {rewardsFor,purchase} from "./rewards";

it("credits once, reconciles edits and never charges twice for a cosmetic",()=>{
  const data=emptyData();
  data.history=[{id:"work",day:"2026-04-15",finished:500*minute,mode:"manual",intervals:[{from:0,to:500*minute,taskId:null}]}];
  data.history.push(data.history[0]!);
  expect(rewardsFor(data)).toMatchObject({xp:500,level:2,coins:10});
  Object.assign(data,purchase(data,"clay"));
  expect(purchase(data,"clay")).toEqual({});
  expect(rewardsFor(data).coins).toBe(0);
  data.history=[];
  expect(rewardsFor(data).xp).toBe(0);
});
it("adds independent task, habit, milestone, goal and weekly reflection credits",()=>{
  const d=emptyData();
  d.tasks=[{...newTask("One","2026-02-04"),done:true}];
  d.habits=[{id:"h",title:"Read",days:[1],checks:["2026-02-02"],target:1,since:"2026-02-01",rest:[]}];
  d.goals=[{id:"g",title:"Finish",due:"",done:false,milestones:[{id:"m",title:"M",done:true}]}];
  d.reviews={"week-2026-02-01":"Reflection","week-2026-02-01-next":"Later"};
  expect(rewardsFor(d).xp).toBe(10+10+30+50+100+20);
});
