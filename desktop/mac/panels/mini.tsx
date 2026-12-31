import { Finish, Primary, Ring, labels, type TimerProps } from "./controls";
export function Mini(p: TimerProps & { open: () => void }) {
  const { title, reached, reachedLabel, rest, t } = labels(p);
  const open = t("Open OlivePace", "افتح أوليف بيس");
  return <div className="row"><Ring view={p.view} size={34}/>
    <button type="button" className="tx" onClick={p.open} title={open}>
      <b className="panel-number">{reached ? rest ? reachedLabel : t("Break time", "وقت الراحة") : <bdi>{p.view.time}</bdi>}</b><div className="caption" dir="auto">{title}</div>
    </button><Finish {...p}/><Primary {...p}/>
  </div>;
}
