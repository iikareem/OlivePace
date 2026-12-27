import {expect,it} from "vitest";
import {summarize} from "./metrics";
import {minute} from "../focus/clock";

it("splits a session across local midnight without rounding or duplicating categories",()=>{
  const from=+new Date("2026-05-12T23:50");
  const to=+new Date("2026-05-13T00:15");
  const rows=summarize([{id:"1",mode:"pomodoro",intervals:[{from,to,taskId:null}],day:"2026-05-13",finished:to}],"2026-05-12","2026-05-14");
  expect(rows.days.get("2026-05-12")?.ms).toBe(10*minute);
  expect(rows.days.get("2026-05-13")?.ms).toBe(15*minute);
  for(const buckets of [rows.hours,rows.tasks,rows.categories,rows.activities]){
    expect(Array.from(buckets.values()).reduce((sum,b)=>sum+b.ms,0)).toBe(25*minute);
  }
  expect(summarize([],"2026-05-12","2026-05-14").total).toBe(0);
});
