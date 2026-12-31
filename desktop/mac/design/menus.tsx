import { useState } from "react";
import { localDay, shiftDay, type Data } from "@/features/workspace/model";
import { CategoryChoice, DateChoice, LengthChoice, LinksChoice, PriorityChoice, TaskChoice } from "../smart/choices";

export function MenusBoard({ data, now }: { data: Data; now: number }) {
  const [category, setCategory] = useState<string>();
  const [links, setLinks] = useState([data.goals[0]!.id, data.habits[0]!.id]);
  const [date, setDate] = useState(shiftDay(localDay(now), 1));
  const [priority, setPriority] = useState<0 | 1 | 2>(1);
  const [task, setTask] = useState<string | null>();
  const [length, setLength] = useState<number>();
  const shared = { held: true, locale: data.language! };
  const finished = data.tasks.find((item) => item.done);
  return (
    <div className="board">
      <div>
        <section>
          <h2>Your own things</h2>
          <p>Search, or create it without leaving.</p>
          <CategoryChoice {...shared} data={data} now={now} value={category} onChange={setCategory} create={() => undefined} query="de" />
        </section>
        <section>
          <h2>Several at once</h2>
          <p>Stays open while you tick.</p>
          <LinksChoice {...shared} data={data} values={links} onChange={setLinks} />
        </section>
      </div>
      <div>
        <section>
          <h2>Dates</h2>
          <p>Type it, or pick it. Dots are busy days.</p>
          <DateChoice {...shared} data={data} now={now} value={date} onChange={setDate} />
        </section>
        <section>
          <h2>Short lists</h2>
          <p>No search when there is nothing to search.</p>
          <PriorityChoice {...shared} value={priority} onChange={setPriority} />
        </section>
      </div>
      <div>
        <section>
          <h2>Tasks</h2>
          <p>Grouped by when, best guess first.</p>
          <TaskChoice {...shared} data={data} now={now} value={task} onChange={setTask} create={() => undefined} />
        </section>
        <section>
          <h2>Lengths</h2>
          <p>Remembers how long it took last time.</p>
          <LengthChoice {...shared} data={data} title={finished?.title} value={length} onChange={setLength} />
        </section>
      </div>
    </div>
  );
}
