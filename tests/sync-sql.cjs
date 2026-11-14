// Optional isolated PostgreSQL-compatible contract test; never connects to WorkBuddy.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');
(async()=>{const db=new PGlite();try{
await db.exec(`CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'') $$;GRANT USAGE ON SCHEMA auth TO authenticated;GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;CREATE TABLE public.e118_progress(owner_id text PRIMARY KEY DEFAULT auth.uid(),data jsonb NOT NULL DEFAULT '{}',updated_at timestamptz NOT NULL DEFAULT now());ALTER TABLE public.e118_progress ENABLE ROW LEVEL SECURITY;CREATE POLICY own ON public.e118_progress TO authenticated USING(owner_id=auth.uid()) WITH CHECK(owner_id=auth.uid());GRANT SELECT,INSERT,UPDATE ON public.e118_progress TO authenticated;`);
await db.exec(fs.readFileSync('release/sync-v2.sql','utf8'));
await db.exec("SET ROLE authenticated;SET request.jwt.claim.sub='synthetic-a';");
const save=async(expected)=>{const r=await db.query('SELECT public.e118_save_progress_v2($1::jsonb,$2::timestamptz) AS result',[JSON.stringify({v:2,cards:{X:{a:1,c:0}}}),expected]);return r.rows[0].result.updated_at;};
const first=await save(null);assert(first);await assert.rejects(save(null),/Conflict/);const second=await save(first);assert.notEqual(second,first);await assert.rejects(save(first),/Conflict/);
await db.exec("SET request.jwt.claim.sub='synthetic-b';");assert.equal((await db.query('SELECT * FROM public.e118_progress')).rows.length,0);await assert.rejects(save(first),/Conflict/);await save(null);
await db.exec("SET request.jwt.claim.sub='';");await assert.rejects(save(null),/Authentication/);
console.log('PASS SQL: additive migration, initial insert, exact-version update, stale/parallel writer rejection, RLS isolation, anonymous rejection.');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exit(1)});
