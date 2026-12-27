import { Award, Check, Coins, Leaf, X } from "lucide-react";
import { localDay, minutesOn, type Screen } from "../workspace/model";
import { companionMood, items, purchase, rewardRules, rewardsFor } from "./rewards";

export function Companion({ screen, small = false }: { screen: Screen; small?: boolean }) {
  const { data, t } = screen;
  const pot = items.find((item) => item.id === data.pot)?.color ?? "#457759";
  const state = companionMood(data);
  if (state === "hidden" || (small && state === "quiet")) return null;
  const rest = state === "break" || state === "paused";
  const mood = {
    quiet: t("Let’s grow together.", "يلا نكبر سوا."),
    break: t("Time to stretch together.", "يلا نفرد ضهرنا شوية."),
    focus: t("I’m focusing with you.", "أنا مركّز معاك."),
    paused: t("Take the time you need.", "خد وقتك براحتك."),
    achievement: t("Look how we’ve grown!", "بصّ كبرنا قد إيه!"),
  }[state];
  return (
    <div className="op-row" data-reaction={state}>
      <svg aria-hidden="true" width={small ? 36 : 92} height={small ? 40 : 100} viewBox="0 0 96 100">
        <path d="M49 50Q47 27 62 15" fill="none" stroke="#578451" strokeWidth="4" />
        <path d="M48 35Q19 39 12 12Q42 8 48 35" fill="#96ae55" />
        <path d="M53 27Q53 4 82 4Q78 30 53 27" fill="#48814e" />
        <path d="M15 46h66l-7 39q-2 9-26 9t-26-9z" fill={pot} />
        <rect x="10" y="41" width="76" height="11" rx="5" fill={pot} />
        <path
          d={rest ? "M29 65q4 4 9 0m19 0q4 4 9 0" : "M34 62v4m28-4v4"}
          fill="none"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {state === "achievement" && <path d="M78 14l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#cc8e32" />}
        <path d="M42 72q6 6 12 0" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <div className="item-copy">
        {small ? (
          <span className="subtle">
            <bdi>{data.companion}</bdi> · {mood}
          </span>
        ) : (
          <>
            <h2>{data.companion}</h2>
            <p className="subtle">{mood}</p>
          </>
        )}
      </div>
    </div>
  );
}

export function Garden({ screen }: { screen: Screen }) {
  const { data, t, now, locale, update } = screen;
  const r = rewardsFor(data);
  const day = localDay(now);
  const challenge = minutesOn(data, day, now) >= 25;
  const badges = [
    [t("First sprout", "أول نبتة"), t("Common", "عادي"), r.minutes > 0],
    [t("Three days in a row", "تلات أيام ورا بعض"), t("Rare", "نادر"), r.streak >= 3],
    [t("Ten hours of focus", "عشر ساعات تركيز"), t("Epic", "مميز"), r.minutes >= 600],
    [t("Five goals reached", "خمسة أهداف"), t("Legendary", "أسطوري"), r.goals >= 5],
  ] as const;
  return (
    <div className="op-stack">
      <section className="op-panel garden-scene">
        <div className="garden-stats">
          <div className="op-row justify-between">
            <h2>
              {t("Level", "مستوى")} {r.level}
            </h2>
            <span className="op-row">
              <Coins size={16} />
              {r.coins}
            </span>
          </div>
          <p>
            {r.xp} XP ·{" "}
            {r.xp < 50
              ? t("Seedling", "شتلة")
              : r.xp < 250
                ? t("Sapling", "شجرة صغيرة")
                : t("Olive grove", "بستان زيتون")}
          </p>
          <progress
            aria-label={t("Level progress", "تقدم المستوى")}
            value={r.xp % rewardRules.level}
            max={rewardRules.level}
          />
          <div className="op-row mt-3">
            {Array.from({ length: Math.min(6, 1 + Math.floor(r.xp / 50)) }, (_, i) => (
              <Leaf key={i} color="var(--color-primary)" size={22} />
            ))}
          </div>
        </div>
      </section>
      <div className="today-grid items-start">
        <div className="op-stack">
          <section className="op-panel">
            <Companion screen={screen} />
            <form
              className="op-row quick-add mt-4"
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("name")).trim();
                if (name) update({ companion: name });
              }}
            >
              <input
                aria-label={t("Companion name", "اسم صاحبك")}
                name="name"
                defaultValue={data.companion}
                required
                maxLength={30}
              />
              <button className="op-secondary">{t("Rename", "غيّر الاسم")}</button>
            </form>
            {items.map((item) => {
              const owned = data.inventory.includes(item.id);
              return (
                <div className="list-line" key={item.id}>
                  <i className="swatch" style={{ background: item.color }} />
                  <span className="item-copy">{locale === "en" ? item.en : item.ar}</span>
                  <button
                    className="text-action"
                    disabled={(!owned && r.coins < item.cost) || item.id === data.pot}
                    onClick={() => update(owned ? { pot: item.id } : purchase(data, item.id))}
                  >
                    {owned ? (
                      item.id === data.pot ? (
                        t("In use", "مستخدم")
                      ) : (
                        t("Use", "استخدم")
                      )
                    ) : (
                      <>
                        <Coins size={15} />
                        {item.cost}
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </section>
          {data.dismissedDay !== day && (
            <section className="op-panel">
              <div className="op-row justify-between">
                <h2>{t("Today’s challenge", "تحدّي النهارده")}</h2>
                <button
                  className="icon-button"
                  aria-label={t("Dismiss", "إخفاء")}
                  onClick={() => update({ dismissedDay: day })}
                >
                  <X size={17} />
                </button>
              </div>
              <p className="op-row">
                {challenge && <Check size={18} />}
                {t("Focus for 25 minutes in total.", "ركّز مجموع ٢٥ دقيقة.")}
              </p>
            </section>
          )}
        </div>
        <section className="op-panel">
          <h2>{t("Personal records", "أرقامك الشخصية")}</h2>
          <p className="subtle my-3">
            {t("Longest streak", "أطول سلسلة")} · {r.streak} {t("days", "أيام")}
          </p>
          <p className="subtle mb-6">
            {t("Longest session", "أطول جلسة")} · {r.best} {t("minutes", "دقيقة")}
          </p>
          <h2>{t("Achievements", "الإنجازات")}</h2>
          {badges.map(([name, rarity, unlocked], index) => (
            <div key={name} className="list-line">
              <Award size={21} className={"rarity rarity-" + index} />
              <div className="item-copy">
                {name}
                <small className="meta">{rarity}</small>
              </div>
              {unlocked ? (
                <Check aria-label={t("Earned", "اتحقّق")} size={18} />
              ) : (
                <small>{t("Locked", "لسه")}</small>
              )}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
