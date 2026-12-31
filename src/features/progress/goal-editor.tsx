import { useState } from "react";
import { Flag, Plus, Target, Trash2 } from "lucide-react";
import { Editor } from "../planning/editor";
import { nameOf, type Goal, type Screen } from "../workspace/model";
import { useDraft } from "../workspace/use-draft";
import { LinkPicker, useLinks } from "./links";

export function GoalForm({ screen, item, close }: { screen: Screen; item: Goal; close: () => void }) {
  const { data, update, locale, t } = screen;
  const { existing, merge, conflict } = useDraft(item, data.goals, t);
  const [milestones, setMilestones] = useState(item.milestones);
  const links = useLinks(screen, item, "goals");
  return (
    <Editor t={t} icon={Target} title={existing ? t("Edit goal", "عدّل الهدف") : t("Add goal", "ضيف هدف")}
      close={close} submit={t("Save goal", "احفظ الهدف")} disabled={links.stale}
      onSubmit={e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const title = String(f.get("title")).trim();
        if (!title || links.stale) return;
        const next = merge({
          ...item,
          ...(title !== nameOf(item, locale) ? { title, ar: undefined } : {}),
          due: String(f.get("due")),
          milestones: milestones.map(m => ({ ...m, title: m.title.trim() })),
          categoryIds: links.categoryIds,
        });
        if (!next) return;
        update({
          goals: existing ? data.goals.map(g => g.id === item.id ? next : g) : [...data.goals, next],
          tasks: links.taskLinks(),
        });
        close();
      }}>
      <label>
        {t("Goal name", "اسم الهدف")}
        <input name="title" dir="auto" maxLength={140} required pattern=".*\S.*"
          placeholder={t("Publish my portfolio", "انشر أعمالي")} defaultValue={nameOf(item, locale)} />
      </label>
      <label>
        {t("Target date", "تاريخ الهدف")}
        <input name="due" type="date" min="1900-01-01" max="9998-12-31" defaultValue={item.due} />
      </label>
      <LinkPicker screen={screen} links={links} kind="goals" />
      <fieldset className="milestone-fields">
        <legend><span className="editor-row"><Flag size={16} />{t("Milestones (optional)", "مراحل الهدف (اختياري)")}</span></legend>
        <div className="field-stack">
          <p className="subtle">
            {t("A milestone is a checkpoint you mark complete, like finishing a first draft.",
              "المرحلة خطوة بتعلّم عليها لما تخلصها، زي إنك تكتب أول مسودة.")}
          </p>
          {milestones.map((m, index) => (
            <div className="op-row" key={m.id}>
              <span className="milestone-index">{(index + 1).toLocaleString(locale)}</span>
              <input name="milestone" aria-label={t("Milestone", "مرحلة")} dir="auto" maxLength={120} required
                pattern=".*\S.*" value={m.title} placeholder={t("Name this checkpoint", "اسم المرحلة")}
                onChange={e => setMilestones(milestones.map(other =>
                  other === m ? { ...m, title: e.target.value } : other))} />
              <button type="button" className="icon-button" aria-label={t("Remove milestone", "امسح المرحلة")}
                onClick={() => setMilestones(milestones.filter(other => other !== m))}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <button type="button" className="text-action add-milestone"
            onClick={() => setMilestones([...milestones, { id: crypto.randomUUID(), title: "", done: false }])}>
            <Plus size={16} />{t("Add milestone", "ضيف مرحلة")}
          </button>
          <p className="editor-hint" role="status">
            <Target size={18} />
            {milestones.length
              ? t("Each milestone is an equal part of your progress. Linked tasks stay connected without adding extra progress.",
                  "كل مرحلة ليها نفس النسبة من الهدف. المهام هتفضل مرتبطة من غير ما تزود النسبة تاني.")
              : t("With milestones, each checkpoint counts equally. Otherwise, progress follows completed linked tasks. With neither, you mark the goal complete.",
                  "لو ضفت مراحل، التقدّم بيتحسب بالمراحل. غير كده بيتحسب بالمهام المرتبطة اللي خلصتها. لو مفيش، علّم على الهدف بنفسك.")}
          </p>
        </div>
      </fieldset>
      {conflict}
    </Editor>
  );
}
