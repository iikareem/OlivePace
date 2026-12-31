import { useState, type CSSProperties } from "react";
import {
  Archive,
  ArrowDown,
  ArrowUp,
  BookOpen,
  BriefcaseBusiness,
  Check,
  CodeXml,
  Coffee,
  Folder,
  Heart,
  House,
  Leaf,
  Palette,
  Star,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Picker, type Choice } from "@/components/ui/picker";
import { currentTime } from "../sync/clock-source";
import { equivalent } from "../workspace/changes";
import { categoryIcons, type Category, type Data, type Screen, type Translate } from "../workspace/model";
import {
  activeCategories,
  archiveCategory,
  categoryColors,
  createCategory,
  moveCategory,
  removeCategory,
  saveCategory,
} from "./categories";

const symbols: Record<Category["icon"], [LucideIcon, string, string]> = {
  folder: [Folder, "Folder", "مجلد"],
  book: [BookOpen, "Book", "كتاب"],
  briefcase: [BriefcaseBusiness, "Work", "شغل"],
  code: [CodeXml, "Code", "برمجة"],
  heart: [Heart, "Heart", "قلب"],
  leaf: [Leaf, "Leaf", "ورقة شجر"],
  home: [House, "Home", "بيت"],
  star: [Star, "Star", "نجمة"],
  palette: [Palette, "Art", "فن"],
  coffee: [Coffee, "Coffee", "قهوة"],
};

export const fallbackLabel = (t: Translate) => t("Uncategorized", "من غير تصنيف");
export function categoryLabel(t: Translate, c?: Category) {
  if (!c) return fallbackLabel(t);
  return (
    c.name +
    (c.status === "removed"
      ? t(" (removed)", " (اتمسح)")
      : c.status === "archived"
        ? t(" (archived)", " (في الأرشيف)")
        : "")
  );
}

export const colorStyle = (color?: string) =>
  ({ "--category-color": color ?? "var(--color-secondary)" }) as CSSProperties;

export function CategoryMark({ category }: { category?: Category }) {
  const Icon = symbols[category?.icon ?? "folder"][0];
  return (
    <span className="category-mark" style={colorStyle(category?.color)} aria-hidden="true">
      <Icon size={18} />
    </span>
  );
}

export function categoryChoices(screen: Screen, categories: Category[]): Choice[] {
  return categories.map(c => ({
    id: c.id, label: categoryLabel(screen.t, c), icon: <CategoryMark category={c} />, detail: c.description,
  }));
}

export function CategoryPicker({ screen, label, name, value, change, exclude, filter, showLabel, current }: {
  screen: Screen;
  label: string;
  name: string;
  value?: string;
  change?: (id: string) => void;
  exclude?: string;
  filter?: Category[];
  showLabel?: boolean;
  current?: string;
}) {
  const [local, setLocal] = useState("");
  const options = filter ?? screen.data.categories?.filter(c =>
    c.id !== exclude && (c.status === "active" || c.id === current)) ?? [];
  const choices = categoryChoices(screen, options);
  choices.unshift({ id: "", label: fallbackLabel(screen.t), icon: <CategoryMark /> });
  if (filter) choices.unshift({ id: "all", label: screen.t("All categories", "كل التصنيفات") });
  return (
    <Picker t={screen.t} label={label} name={name} choices={choices} showLabel={showLabel}
      value={value ?? (options.some(c => c.id === local) ? local : "")} choose={change ?? setLocal} />
  );
}

export function CategoryStyle({
  t,
  draft,
  change,
}: {
  t: Translate;
  draft: Pick<Category, "color" | "icon">;
  change: (patch: Partial<Pick<Category, "color" | "icon">>) => void;
}) {
  return (
    <>
      <fieldset>
        <legend>{t("Icon", "الأيقونة")}</legend>
        <div className="category-swatches">
          {categoryIcons.map((key) => {
            const [Icon, en, ar] = symbols[key];
            return (
              <button
                type="button"
                key={key}
                aria-pressed={draft.icon === key}
                aria-label={t(en, ar)}
                title={t(en, ar)}
                onClick={() => change({ icon: key })}
              >
                <Icon size={19} />
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("Color", "اللون")}</legend>
        <div className="category-swatches">
          {categoryColors.map((color) => (
            <button
              type="button"
              key={color}
              aria-pressed={draft.color === color}
              aria-label={t("Color ", "لون ") + color}
              style={colorStyle(color)}
              onClick={() => change({ color })}
            >
              <span className="category-dot" />
              {draft.color === color && <Check size={14} />}
            </button>
          ))}
          <input
            type="color"
            aria-label={t("Custom color", "لون مخصص")}
            value={draft.color}
            onChange={(e) => change({ color: e.target.value })}
          />
        </div>
      </fieldset>
    </>
  );
}

export function CategoryEditor({
  screen,
  original,
  close,
  apply,
}: {
  screen: Screen;
  original?: Category;
  close: () => void;
  apply: (patch: Partial<Data>, undo?: boolean) => void;
}) {
  const { t, data } = screen;
  const [draft, setDraft] = useState(
    () => original ?? createCategory("", currentTime(), data.categories?.length),
  );
  const [mode, setMode] = useState<"edit" | "archive" | "remove">("edit");
  const [destination, setDestination] = useState<string>("");
  const [error, setError] = useState(false);
  const [initialTasks] = useState(() => data.tasks.filter((task) => task.categoryId === draft.id));
  const tasks = data.tasks.filter((task) => task.categoryId === draft.id);
  const archived = original?.status === "archived";
  const active = activeCategories(data);
  const position = active.findIndex((c) => c.id === draft.id);
  const stale =
    !equivalent(
      original,
      data.categories?.find((c) => c.id === draft.id),
    ) ||
    (mode !== "edit" && !equivalent(initialTasks, tasks));
  const unavailable = destination && !active.some((c) => c.id === destination);
  const done = (patch: Partial<Data>, undo = false) => {
    if (stale) return;
    apply(patch, undo);
    close();
  };
  const heading =
    mode === "remove"
      ? t("Remove category", "امسح التصنيف")
      : mode === "archive"
        ? t("Archive category", "أرشف التصنيف")
        : original
          ? t("Edit category", "عدّل التصنيف")
          : t("New category", "تصنيف جديد");
  return (
    <Dialog title={heading} close={close} closeLabel={t("Close", "اقفل")}>
      {stale && (
        <p role="alert">
          {t("This category changed. Reopen it to review.", "التصنيف اتغيّر. افتحه تاني للمراجعة.")}
        </p>
      )}
      {mode === "edit" ? (
        <form
          className="op-form"
          onSubmit={(e) => {
            e.preventDefault();
            const patch = saveCategory(data, draft, currentTime());
            if (!patch) return setError(true);
            done(patch);
          }}
        >
          <label>
            {t("Category name", "اسم التصنيف")}
            <input
              name="name"
              required
              maxLength={60}
              dir="auto"
              value={draft.name}
              onChange={(e) => {
                setError(false);
                setDraft({ ...draft, name: e.target.value });
              }}
            />
          </label>
          {error && (
            <p role="alert">
              {t(
                "Choose a unique name, including archived categories. Uncategorized is built in.",
                "اختار اسم مختلف حتى عن التصنيفات المؤرشفة. «من غير تصنيف» موجود تلقائي.",
              )}
            </p>
          )}
          <label>
            {t("Description (optional)", "الوصف (اختياري)")}
            <textarea
              name="description"
              maxLength={400}
              rows={2}
              dir="auto"
              value={draft.description ?? ""}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </label>
          <CategoryStyle t={t} draft={draft} change={(change) => setDraft({ ...draft, ...change })} />
          <div className="op-actions">
            <button className="op-primary" disabled={stale}>
              {t("Save category", "احفظ التصنيف")}
            </button>
            {position >= 0 &&
              ([-1, 1] as const).map((step) => {
                const target = active[position + step];
                const Icon = step < 0 ? ArrowUp : ArrowDown;
                const label =
                  step < 0
                    ? t("Move category up", "طلّع التصنيف لفوق")
                    : t("Move category down", "نزّل التصنيف لتحت");
                return (
                  <button
                    type="button"
                    className="icon-button op-secondary"
                    aria-label={label}
                    title={label}
                    key={step}
                    disabled={stale || !target || !equivalent(original, draft)}
                    onClick={() => done(moveCategory(data, draft.id, target!.id, currentTime()))}
                  >
                    <Icon size={17} />
                  </button>
                );
              })}
          </div>
          {original && (
            <div className="op-actions justify-between">
              <button
                type="button"
                className="text-action"
                disabled={stale}
                onClick={() =>
                  archived
                    ? done(archiveCategory(data, draft.id, false, currentTime()), true)
                    : setMode("archive")
                }
              >
                <Archive size={16} />
                {archived ? t("Restore category", "رجّع التصنيف") : t("Archive category", "أرشف التصنيف")}
              </button>
              <button
                type="button"
                className="text-action danger"
                disabled={stale}
                onClick={() => setMode("remove")}
              >
                <Trash2 size={16} />
                {t("Remove category", "امسح التصنيف")}
              </button>
            </div>
          )}
        </form>
      ) : (
        <div className="op-form">
          <div className="op-row">
            <CategoryMark category={original} />
            <bdi className="item-copy">
              {original?.name} · {tasks.length} {t("tasks", "مهام")}
            </bdi>
          </div>
          {mode === "remove" && !!tasks.length && (
            <>
              <CategoryPicker screen={screen} name="destination" showLabel label={t("Move tasks to", "انقل المهام لـ")}
                value={destination} change={setDestination} exclude={draft.id} />
              {!archived && (
                <button className="op-secondary" disabled={stale} onClick={() => setMode("archive")}>
                  {t("Archive with tasks", "أرشف مع المهام")}
                </button>
              )}
            </>
          )}
          <p className="subtle">
            {mode === "archive"
              ? t(
                  "Tasks will be hidden with this category. Restore it to bring them back. Focus history stays intact.",
                  "المهام هتستخبى مع التصنيف وهترجع لما ترجّعه. سجل التركيز محفوظ.",
                )
              : t(
                  "Focus history stays under the original category. Archived tasks stay archived.",
                  "سجل التركيز هيفضل في التصنيف الأصلي والمهام المؤرشفة هتفضل في الأرشيف.",
                )}
          </p>
          <div className="op-actions">
            <button
              className="op-secondary danger"
              disabled={stale || !!unavailable}
              onClick={() =>
                done(
                  mode === "archive"
                    ? archiveCategory(data, draft.id, true, currentTime())
                    : removeCategory(data, draft.id, destination, currentTime()),
                  true,
                )
              }
            >
              {mode === "archive" ? t("Confirm archive", "أكّد الأرشفة") : t("Confirm removal", "أكّد المسح")}
            </button>
            <button className="text-action" onClick={close}>
              {t("Cancel", "إلغاء")}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
