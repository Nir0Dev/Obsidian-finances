import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

export async function createTestPGlite() {
  return new PGlite({ extensions: { vector } });
}

export async function initSupabaseAuthStub(db) {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; " +
      "create schema auth; " +
      "create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$; " +
      "grant usage on schema auth to authenticated, anon; " +
      "grant execute on function auth.jwt() to authenticated, anon;",
  );
}

export async function applyAllMigrations(db) {
  const dir = new URL("../../supabase/migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of files) {
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  }
  return files;
}

export async function createMigratedTestDb() {
  const db = await createTestPGlite();
  await initSupabaseAuthStub(db);
  await applyAllMigrations(db);
  return db;
}
