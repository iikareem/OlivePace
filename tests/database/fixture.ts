import type { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

export const migrationNames = readdirSync("supabase/migrations")
  .filter((file) => file.endsWith(".sql"))
  .sort();
export const migrations = migrationNames.map((file) => readFileSync("supabase/migrations/" + file, "utf8"));

// This disposable database fixture supplies an Auth schema, never a login endpoint.
export async function prepareDatabase(db: PGlite, scripts = migrations) {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create publication supabase_realtime;
    create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `);
  for (const sql of scripts) await db.exec(sql);
}
