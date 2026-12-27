import { notFound } from "next/navigation";
import { requestPreferences } from "@/lib/request-preferences";
import { Workspace } from "@/features/workspace/workspace";

export default async function PreviewPage() {
  if (process.env.NODE_ENV !== "development") notFound();
  return <Workspace preferences={await requestPreferences()} preview />;
}
