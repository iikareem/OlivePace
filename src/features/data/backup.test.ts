import {expect,it} from "vitest";
import {sampleData} from "../workspace/sample";
import {decodeBackup,encodeBackup,historyCsv} from "./backup";
import {startFocus} from "../focus/actions";

it("previews a versioned backup, rebinds sample IDs and preserves links on repeated restore",()=>{
  const now=+new Date("2026-06-14T10:00");
  const data=sampleData(now);
  Object.assign(data,startFocus(data,data.selected,now-5000));
  const json=encodeBackup(data,now);
  const restored=decodeBackup(json);
  expect(restored.history).toHaveLength(1);
  expect(restored.clock?.since).toBe(null);
  expect(restored.tasks[0]?.habits).toEqual([restored.habits[0]?.id]);
  expect(restored.habits[0]?.id).toMatch(/^[a-f0-9-]{36}$/);
  expect(decodeBackup(encodeBackup(restored,now)).tasks).toEqual(restored.tasks);
  expect(()=>decodeBackup(json.replace('"version":1','"version":999'))).toThrow();
  expect(()=>decodeBackup('{"version":1,"data":{"user_id":"someone"}}')).toThrow();
});
it("rejects duplicate IDs, broken links and overlapping allocations",()=>{
  const data=sampleData(Date.now());
  const session=data.history[0]!;
  data.history.push(session);
  expect(()=>decodeBackup(encodeBackup(data))).toThrow();
  data.history[1]={...session,id:crypto.randomUUID()};
  expect(()=>decodeBackup(encodeBackup(data))).toThrow();
  data.history.pop();
  data.tasks[0]!.parent="unknown";
  expect(()=>decodeBackup(encodeBackup(data))).toThrow();
});
it("escapes commas, quotes and spreadsheet formulas in CSV",()=>{
  const data=sampleData(Date.now());
  data.history[0]!.note='=A1,"test"';
  expect(historyCsv(data)).toContain(`"'=A1,""test"""`);
});
