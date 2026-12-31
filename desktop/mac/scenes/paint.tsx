import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { scenes, type SceneId } from "./scenes";

// Nothing is kept here: only the picture on screen and the one coming in stay in memory.
async function readyScene(id: SceneId) {
  const { file } = scenes[id];
  if (!file) return;
  const image = new Image();
  image.src = file;
  await image.decode();
}

// Picks once the picture has opened, with what the page knows by then.
export function useReadyPick(open: boolean, pick: (id: SceneId) => void, fail: () => void) {
  const latest = useRef({ pick, fail });
  useLayoutEffect(() => { latest.current = { pick, fail }; });
  const request = useRef(0);
  useLayoutEffect(() => () => { request.current++; }, [open]);
  return (id: SceneId) => {
    const pickRequest = ++request.current;
    void readyScene(id).then(
      () => { if (request.current === pickRequest) latest.current.pick(id); },
      () => { if (request.current === pickRequest) latest.current.fail(); },
    );
  };
}

function layer(id: SceneId) {
  const scene = scenes[id];
  if (!scene.file) return { backgroundImage: "none" };
  const haze = `radial-gradient(ellipse 240px 250px at var(--cx) 258px,${scene.haze} 35%,transparent 100%)`;
  return { backgroundImage: `${haze},${scene.veil},url("${scene.file}")` };
}

// Shows the newest picture asked for. Going back turns a running fade around; a third picture
// lets that fade end quickly first, so nothing on screen ever jumps.
export function usePainting(scene: SceneId) {
  const [layers, setLayers] = useState([scene]);
  const [fromOpacity, setFromOpacity] = useState(0);
  const [error, setError] = useState<SceneId | null>(null);
  const incoming = useRef<HTMLDivElement>(null);
  const shown = layers.at(-1)!;
  const settle = useCallback((id: SceneId) => setLayers((now) => now.length === 2 && now[1] === id ? [id] : now), []);
  const show = useEffectEvent((next: SceneId) => {
    setError(null);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLayers([next]);
      return;
    }
    const opacity = incoming.current ? Number(getComputedStyle(incoming.current).opacity) : 1;
    setFromOpacity(1 - opacity);
    setLayers([shown, next]);
  });
  useLayoutEffect(() => {
    if (shown === scene) return;
    if (layers.length === 2 && layers[0] !== scene) {
      const fades = incoming.current?.getAnimations() ?? [];
      for (const fade of fades) { fade.playbackRate = 5; fade.play(); }
      if (!fades.length) settle(shown);
      return;
    }
    let wanted = true;
    readyScene(scene).then(() => {
      if (wanted) show(scene);
    }, () => { if (wanted) setError(scene); });
    return () => { wanted = false; };
  }, [scene, shown, layers, settle]);
  return { layers, shown, incoming, fromOpacity, settle, failed: error === scene && shown !== scene };
}

export function Paint({ layers, incoming, fromOpacity, settle }: ReturnType<typeof usePainting>) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stage = root.current?.closest<HTMLElement>(".focus");
    const center = stage?.querySelector(".center");
    if (!stage || !center) return;
    const place = () => {
      const a = center.getBoundingClientRect();
      stage.style.setProperty("--cx", `${a.left - stage.getBoundingClientRect().left + a.width / 2}px`);
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(center);
    watch.observe(stage);
    return () => watch.disconnect();
  }, []);
  return (
    <div className="backdrop" ref={root} aria-hidden="true">
      {layers.map((id, index) => (
        <div key={id} ref={index ? incoming : undefined} className={index ? "painting in" : "painting"} data-scene={id}
          style={{ ...layer(id), "--paint-from": fromOpacity } as CSSProperties} onAnimationEnd={index ? () => settle(id) : undefined} />
      ))}
    </div>
  );
}
