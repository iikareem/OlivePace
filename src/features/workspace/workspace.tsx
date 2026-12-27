"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { CalendarDays, ChartNoAxesColumn, CheckCheck, ChevronRight, Ellipsis, FlaskConical, Leaf, Settings, Sun, Target, Timer as TimerIcon } from "lucide-react";
import { PreferencesBar } from "../sign-in/preferences-bar";
import { directionFor, type Preferences, preferenceCookies } from "@/lib/preferences";
import { digits, readClock } from "../focus/clock";
import { SettingsPage } from "./settings";
import { FocusEffects } from "../focus/effects";
import { Timer } from "../focus/timer";
import { Plan, Capture } from "../planning/plan";
import { History } from "../focus/history";
import { TaskList } from "../planning/tasks";
import { recurring } from "../planning/planning";
import { localDay } from "./model";
import { Habits, Goals } from "../progress/trackers";
import { Garden } from "../garden/garden";
import { Reports } from "../reports/reports";
import { Today } from "./today";
import { pages, type Data, type Page, type Screen } from "./model";
import { sampleData } from "./sample";
import "./workspace.css";

const previewKey = "olivepace:preview:v1";
const icons = {today:Sun, focus:TimerIcon, plan:CalendarDays,habits:CheckCheck,goals:Target,
  insights:ChartNoAxesColumn,garden:Leaf,settings:Settings};

function locationPage(home:Page) {
  return pages.find(key=>key===location.hash.slice(1)) ?? home;
}

export function Workspace({preferences,preview}:{preferences:Preferences;preview:boolean}) {
  const [data,setData] = useState<Data | null>(null);
  const [now,setNow] = useState(0);
  const [page,setPage] = useState<Page>("today");
  const [more,setMore] = useState(false);
  const [failed,setFailed] = useState(false);
  const [{locale,theme},setPreferences] = useState(preferences);
  const t = (en:string,ar:string) => locale==="en"?en:ar;

  useEffect(()=>{
    if (!preview || process.env.NODE_ENV!=="development") return;
    const load = () => {
      const time = Date.now();
      try {
        const raw = localStorage.getItem(previewKey);
        const record: Data = raw ? JSON.parse(raw) : sampleData(time);
        const tasks=recurring(record.tasks,localDay(time));
        const changed=tasks!==record.tasks;
        record.tasks=tasks;
        if(!raw || changed) localStorage.setItem(previewKey,JSON.stringify(record));
        setData(record);
        setPage(locationPage(record.home));
      } catch {
        setData(sampleData(time));setFailed(true);
      }
      setNow(time);
    };
    load();
    const sync = (e:StorageEvent)=>{ if(e.key===previewKey)load(); };
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[preview]);

  const home = data?.home ?? "today";
  const running = data?.clock?.since != null;
  useEffect(()=>{
    const tick = ()=>setNow(Date.now());
    const change = ()=>{setPage(locationPage(home));setMore(false);window.scrollTo(0,0);};
    const id = setInterval(tick,running?350:10_000);
    document.addEventListener("visibilitychange",tick);
    window.addEventListener("hashchange",change);
    return ()=>{clearInterval(id);window.removeEventListener("hashchange",change);document.removeEventListener("visibilitychange",tick);};
  },[running,home]);

  if(!data) return <main className="p-8">{t("Opening OlivePace…","بنفتح OlivePace…")}</main>;
  const update = (patch:Partial<Data>) => {
    const next = {...data,...patch};
    setNow(Date.now());setData(next);
    if(preview && process.env.NODE_ENV==="development"){
      try {localStorage.setItem(previewKey,JSON.stringify(next));setFailed(false);} catch {setFailed(true);}
    }
  };
  const go = (next:Page)=>{setMore(false);location.hash=next;};
  const screen: Screen = {data,update,now,t,go,locale};
  const titles = {today:t("Today","النهارده"),focus:t("Focus","التركيز"),plan:t("Plan","الخطة"),
    habits:t("Habits","العادات"),goals:t("Goals","الأهداف"),insights:t("Insights","التقارير"),
    garden:t("Garden","الجنينة"),settings:t("Settings","الإعدادات")};
  const navItem = (key:Page) => {
    const Icon = icons[key];
    return <a href={"#"+key} key={key} onClick={()=>setMore(false)} aria-current={key===page?"page":undefined}>
      <Icon size={19}/>{titles[key]}</a>;
  };
  const current = data.clock ? readClock(data.clock,now) : null;
  return <div className="workspace">
    <FocusEffects screen={screen}/><title>{titles[page]+" · OlivePace"}</title>
    <aside className="sidebar">
      <div className="op-logo" dir="ltr"><Image src="/olivepace.svg" alt="" width={32} height={32}/>OlivePace</div>
      <nav aria-label={t("Main navigation","القائمة الرئيسية")}>{pages.slice(0,6).map(navItem)}</nav>
      <nav className="mt-auto" aria-label={t("Preferences","التفضيلات")}>{data.rewards!=="off" && navItem("garden")}{navItem("settings")}</nav>
      {preview && <div className="preview-label"><FlaskConical size={17}/>{t("Local preview","معاينة محلية")}</div>}
    </aside>
    <main className="workspace-main">
      <header className="workspace-head">
        <div><p className="subtle">{new Date(now).toLocaleDateString(locale,{weekday:"long", month:"long",day:"numeric"})}</p>
          <h1>{titles[page]}</h1></div>
        <PreferencesBar locale={locale} theme={theme} onLanguageChange={next=>{
          document.documentElement.dir=directionFor(next);document.documentElement.lang=next;
          document.cookie=preferenceCookies.locale+"="+next+"; Path=/; Max-Age=31536000; SameSite=Lax";
          setPreferences({locale:next,theme});
        }} onThemeChange={next=>{
          document.documentElement.dataset.theme=next;
          document.cookie=preferenceCookies.theme+"="+next+"; Path=/; Max-Age=31536000; SameSite=Lax";
          setPreferences({locale,theme:next});
        }}/>
      </header>
      {failed && <p role="alert">{t("Changes couldn’t be saved on this device.","التعديلات ما اتحفظتش على الجهاز ده.")}</p>}
      {current && page!=="focus" && (page!=="today" || !!data.layouts) && <a className="active-strip" href="#focus"><TimerIcon size={17}/>
        {t("Current timer","المؤقت الحالي")} <bdi dir="ltr">{digits(current.remaining??current.elapsed,current.remaining!==null)}</bdi><ChevronRight size={16}/></a>}
      {page==="today" && <Today screen={screen}/>}
      {page==="focus" && <div className="focus-page"><Timer screen={screen} large/><Capture screen={screen}/><TaskList screen={screen} queue/><History screen={screen}/></div>}
      {page==="plan" && <Plan screen={screen}/>}
      {page==="habits" && <Habits screen={screen}/>}
      {page==="goals" && <Goals screen={screen}/>}
      {page==="insights" && <Reports screen={screen}/>}
      {page==="garden" && data.rewards!=="off" && <Garden screen={screen}/>}
      {(page==="settings" || (page==="garden" && data.rewards==="off")) && <SettingsPage screen={screen}/>}
      {preview && <p className="mobile-only preview-label"><FlaskConical size={16}/>{t("Local preview · Sample data","معاينة محلية · بيانات تجريبية")}</p>}
    </main>
    {more && <nav className="more-menu mobile-only">{pages.slice(3).filter(k=>k!=="garden"||data.rewards!=="off").map(navItem)}</nav>}
    <nav className="bottom-bar mobile-only">{pages.slice(0,3).map(navItem)}
      <button aria-expanded={more} onClick={()=>setMore(!more)}><Ellipsis size={19}/>{t("More","المزيد")}</button>
    </nav>
  </div>;
}
