import "./environment";
import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { applyAppearance } from "@/lib/appearance";
import { quiet, type Sound } from "@/features/focus/sounds";
import { fixture, FIXTURE_NOW } from "./fixture";
import {
  CategoryChoice, DateChoice, LengthChoice, LinksChoice, PriorityChoice, ProfileChoice, SoundChoice, TaskChoice,
} from "../smart/choices";

const query = new URLSearchParams(location.hash.slice(1));
const locale = query.get("lang") === "ar" ? "ar-EG" as const : "en" as const;
applyAppearance({ locale, theme: "light", palette: "classic" });
const data = fixture(locale);
const shared = { data, now: FIXTURE_NOW, locale };

function Line({ name, value, children }: { name: string; value: unknown; children: ReactNode }) {
  return <div className="row" id={name}>{children}<output>{String(value)}</output></div>;
}

function Harness() {
  const [priority, setPriority] = useState<0 | 1 | 2>(1);
  const [category, setCategory] = useState(data.categories![1]!.id);
  const [created, setCreated] = useState("");
  const [task, setTask] = useState<string | null>(null);
  const [due, setDue] = useState<[string, string?]>(["2027-01-01"]);
  const [length, setLength] = useState(25);
  const [links, setLinks] = useState<string[]>([]);
  const [sound, setSound] = useState<Sound>("wood");
  const [profile, setProfile] = useState("default");
  return (
    <main style={{ height: 760, padding: 24, display: "flex", flexDirection: "column", gap: 12, overflow: "hidden" }}>
      <Line name="priority" value={priority}><PriorityChoice locale={locale} value={priority} onChange={setPriority} /></Line>
      <Line name="category" value={`${category} ${created}`}><CategoryChoice {...shared} value={category} onChange={setCategory} create={setCreated} /></Line>
      <Line name="task" value={task}><TaskChoice {...shared} value={task} onChange={setTask} /></Line>
      <Line name="date" value={due.filter(Boolean).join(" ")}><DateChoice {...shared} value={due[0]} time={due[1]} onChange={(...next) => setDue(next)} /></Line>
      <Line name="length" value={length}><LengthChoice {...shared} title="Outline the portfolio" value={length} onChange={setLength} /></Line>
      <Line name="links" value={links.join(" ")}><LinksChoice {...shared} values={links} onChange={setLinks} /></Line>
      <Line name="sound" value={sound}><SoundChoice locale={locale} audio={quiet} value={sound} onChange={setSound} /></Line>
      <input aria-label="Elsewhere" />
      <span className="sp" />
      <Line name="bottom" value={links.length}><LinksChoice {...shared} align="end" values={links} onChange={setLinks} /></Line>
      <Line name="profile" value={profile}><ProfileChoice {...shared} value={profile} onChange={setProfile} /></Line>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Harness />);
document.documentElement.dataset.ready = "1";
