import { expect, it } from "vitest";
import type { Data } from "@/features/workspace/model";
import { changedSince } from "./changed-since";
import { fixture } from "./design/fixture";
import { withState } from "./design/states";

const before = fixture("en");
const said = (data: Partial<Data>, past = before, known = true) =>
  changedSince({ ...past, ...data }, past, known, "en").map(({ name, note }) => name ? `${name}, ${note}` : note);
const change = (id: string, patch: Partial<Data["tasks"][number]>) => before.tasks.map((task) => task.id === id ? { ...task, ...patch } : task);

it("names what each side did since both had the same", () => {
  expect(said({})).toEqual([]);
  expect(said({ tasks: change("notes", { title: "Read the notes" }) })).toEqual(["Read the notes, renamed"]);
  expect(said({ tasks: change("notes", { done: true }) })).toEqual(["Review this week’s notes, done"]);
  expect(said({ tasks: change("outline", { done: false }) })).toEqual(["Outline the portfolio, reopened"]);
  expect(said({ tasks: change("notes", { archived: true }) })).toEqual(["Review this week’s notes, archived"]);
  expect(said({ tasks: change("notes", { minutes: 90 }) })).toEqual(["Review this week’s notes, changed"]);
  expect(said({ tasks: change("notes", { categoryId: before.categories![1]!.id }) })).toEqual(["Review this week’s notes, moved to Design"]);
  expect(said({ tasks: before.tasks.filter((task) => task.id !== "draft") })).toEqual(["Draft the cover layout, removed"]);
  expect(said({ habits: before.habits.map((habit) => habit.id === "walk" ? { ...habit, checks: [] } : habit) })).toEqual(["Take a walk, changed"]);
  expect(said({ categories: before.categories!.map((item, index) => index ? item : { ...item, name: "Book" }) })).toEqual(["Book, renamed"]);
  expect(said({ history: before.history.slice(2) })).toEqual(["2 sessions removed"]);
  expect(said({ history: before.history.map((entry, index) => index ? entry : { ...entry, rating: 1 }) })).toEqual(["1 session edited"]);
  expect(said({ clock: null })).toEqual(["Timer finished"]);
  expect(said({ daily: 30, reviews: { "2026-12-27": "Good" } })).toEqual(["Reviews changed", "Settings changed"]);
  expect(said({ tasks: [...before.tasks].reverse() })).toEqual(["Another order in Plan"]);
});

it("matches the two versions of the design", () => {
  const past = withState(before, ["pastClashBase"]);
  expect(said(withState(past, ["pastClashHere"]), past)).toEqual(["Draft the cover layout, added", "Review this week’s notes, renamed"]);
  expect(said(withState(past, ["pastClashThere"]), past)).toEqual(["Outline the portfolio, done", "1 more session"]);
});

it("says only what is certain when the common version is gone", () => {
  const other = { ...before, tasks: change("notes", { done: true, title: "Read the notes" }), history: [] };
  expect(changedSince(before, other, false, "en").map(({ name, note }) => `${name ?? ""} ${note}`)).toEqual(["Review this week’s notes renamed", ` ${before.history.length} more sessions`]);
  const missing = { ...before, tasks: before.tasks.slice(1) };
  expect(changedSince(missing, before, false, "en")).toEqual([]);
  expect(changedSince(before, missing, false, "en")).toEqual([{ name: "Write the project introduction", note: "added" }]);
});
