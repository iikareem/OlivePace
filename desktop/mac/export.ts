import { encodeBackup, historyCsv } from "@/features/data/backup";
import { localDay, type Data, type Translate } from "@/features/workspace/model";
import { macHost } from "./host";

// Asks where the file goes. Tells how it went, and nothing when the person changed their mind.
export async function exportFile(name: string, contents: string, t: Translate, tell: (text: string) => void) {
  try {
    const saved = await macHost()?.save(name, contents);
    if (saved) tell(t("Saved", "اتحفظ"));
  } catch {
    tell(t("Couldn’t save the file. Try another folder.", "ماقدرناش نحفظ الملف. جرّب مكان تاني."));
  }
}

const dated = (now: number) => "olivepace-" + localDay(now);
export const historyFile = (data: Data, now: number) => [dated(now) + ".csv", historyCsv(data)] as const;
export const backupFile = (data: Data, now: number, note = "") => [dated(now) + note + ".json", encodeBackup(data)] as const;
