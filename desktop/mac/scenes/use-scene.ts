import { useEffect, useState, useSyncExternalStore } from "react";
import type { Data } from "@/features/workspace/model";
import { liveLook, scenesVersion, tidyScenes, watchScenes, type Look, type SceneId } from "./scenes";

export const useScenes = () => useSyncExternalStore(watchScenes, scenesVersion);

// The profile sheet shows its picture on the page behind it before it is applied.
let trying: SceneId | null = null;
const watching = new Set<() => void>();
const watch = (listen: () => void) => { watching.add(listen); return () => { watching.delete(listen); }; };
export function useTryScene(scene: SceneId | null) {
  useEffect(() => {
    trying = scene;
    watching.forEach((listen) => listen());
    return () => {
      trying = null;
      watching.forEach((listen) => listen());
    };
  }, [scene]);
}

export function useFocusScene(data: Data, now: number): Look & { preview: SceneId | null; setPreview: (id: SceneId | null) => void } {
  useScenes();
  const [preview, setPreview] = useState<SceneId | null>(null);
  const tried = useSyncExternalStore(watch, () => trying);
  const look = liveLook(data, now);
  return { ...look, scene: preview ?? tried ?? look.scene, preview, setPreview };
}

export function useTidyScenes(data: Data) {
  useEffect(() => { tidyScenes(data); }, [data]);
}
