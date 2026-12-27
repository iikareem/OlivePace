import { notFound } from "next/navigation";
import { requestPreferences } from "@/lib/request-preferences";
import { Preview } from "@/features/workspace/preview";

export default async function PreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Preview preferences={await requestPreferences()} />;
}
