import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.10.0";
import { snapshotRecord, validGithubCaptureClaims, validGithubNarAnalysisClaims } from "./records.ts";

const ISSUER = "https://oidc.vercel.com/hunaken-akademia";
const VERCEL_JWKS = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));
const GH_ISSUER = "https://token.actions.githubusercontent.com";
const GH_JWKS = createRemoteJWKSet(new URL(GH_ISSUER + "/.well-known/jwks"));
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { autoRefreshToken: false, persistSession: false } });
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const summaryCache = new Map<string,{ value: unknown; until: number }>();

type Identity = "production" | "preview" | "github-capture" | "github-nar-analysis";

async function identity(req: Request): Promise<Identity> {
  const header = req.headers.get("authorization") ?? "";
  if (!header.startsWith("Bearer ")) throw new Error("Unauthorized");
  const token = header.slice(7);
  // Issuer is only a routing hint here; signature, issuer, audience and claims are all verified below.
  const unverified = JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
  if (unverified.iss === GH_ISSUER) {
    const { payload } = await jwtVerify(token, GH_JWKS, { issuer: GH_ISSUER, audience: "rein-supabase-archive-v1" });
    if (validGithubCaptureClaims(payload)) return "github-capture";
    if (validGithubNarAnalysisClaims(payload)) return "github-nar-analysis";
    throw new Error("Unauthorized workflow");
  }
  const { payload } = await jwtVerify(token, VERCEL_JWKS, { issuer: ISSUER, audience: "https://vercel.com/hunaken-akademia" });
  if (payload.owner_id !== "team_JoV13Y5pkEXrjvf8JCKP6tNY" || payload.project_id !== "prj_8X6LIxRxvKKNyVQWxFKF6AQJ6wrm" || !["production","preview"].includes(String(payload.environment))) throw new Error("Unauthorized project");
  return payload.environment as "production" | "preview";
}

function checked<T>(result: { data: T; error: any }) { if (result.error) throw new Error(result.error.message); return result.data; }

function validNarAnalysis(report: any) {
  const coverage = report?.coverage;
  const baseline = report?.market_baseline;
  const rate = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
  return report?.status === "partial_rolling_analysis"
    && Number.isInteger(coverage?.chunks) && coverage.chunks > 0
    && dateValid(coverage?.date_from) && dateValid(coverage?.date_to) && coverage.date_from <= coverage.date_to
    && Number.isInteger(coverage?.races) && coverage.races >= 0
    && Number.isInteger(coverage?.runners) && coverage.runners >= 0
    && Number.isInteger(coverage?.racecourses) && coverage.racecourses >= 0
    && rate(baseline?.pop1_win_rate)
    && rate(baseline?.pop1_top3_rate);
}

const raceIdValid = (id: unknown) => typeof id === "string" && /^\d{10,12}$/.test(id);
const dateValid = (date: unknown) => typeof date === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date));

Deno.serve(async req => {
 if (req.method !== "POST") return json({error:"Method not allowed"},405);
 let who: Identity;
 try { who = await identity(req); } catch { return json({error:"Unauthorized"},401); }
 try {
  const text = await req.text();
  if (text.length > 1_000_000) return json({error:"Too large"},413);
  const b = JSON.parse(text);
  if (!b || typeof b !== "object" || Array.isArray(b)) return json({error:"Invalid request"},400);
  const action = b.action;
  if (action === "health") return json({ok:true,identity:who});

  if (who === "github-capture") {
   const path = b.path;
   if (typeof path !== "string" || !/^daily\/(?:jra|nar)\/20\d{2}\/20\d{2}-\d{2}-\d{2}\.(?:tar\.gz|manifest\.json)$/.test(path)) return json({error:"Invalid archive path"},400);
   const storage = admin.storage.from("baken-archive");
   if (action === "exists") {
    // HEAD/exists reports missing objects as errors on this Storage deployment.
    // Listing the exact basename distinguishes absence from an actual service error.
    const split = path.lastIndexOf("/"), name = path.slice(split + 1);
    const objects = checked(await storage.list(path.slice(0, split), {search:name, limit:1}));
    return json({exists:objects.some((object:any)=>object.name===name)});
   }
   if (action === "sign-upload") { const value = checked(await storage.createSignedUploadUrl(path, {upsert:true})); return json({signed_url:value.signedUrl}); }
   if (action === "sign-download") { const value = checked(await storage.createSignedUrl(path, 600)); return json({signed_url:value.signedUrl}); }
   return json({error:"Forbidden action"},403);
  }

  if (who === "github-nar-analysis") {
   if (action === "nar-history-current") {
    const release = checked(await admin.from("rein_nar_model_releases").select("report").eq("id",true).single());
    const report = release.report, sha = report.profileSha, stateSha = report.profileRefresh?.stateSha;
    if (!/^[a-f0-9]{64}$/.test(sha ?? "")) return json({error:"Invalid current profile"},400);
    let state_url = null;
    if (/^[a-f0-9]{64}$/.test(stateSha ?? "")) state_url = checked(await admin.storage.from("baken-archive").createSignedUrl(`nar/profile-state/${stateSha}.json.gz`,600)).signedUrl;
    return json({profileSha:sha,stateSha,state_url,dateTo:report.profileRefresh?.historyThrough ?? report.coverage.date_to});
   }
   if (action === "nar-daily-download") {
    if (typeof b.path !== "string" || !/^daily\/nar\/20\d{2}\/20\d{2}-\d{2}-\d{2}\.tar\.gz$/.test(b.path)) return json({error:"Invalid daily archive"},400);
    const signed = checked(await admin.storage.from("baken-archive").createSignedUrl(b.path,600));
    return json({signed_url:signed.signedUrl});
   }
   if (action === "publish-nar-history") {
    const release = checked(await admin.from("rein_nar_model_releases").select("report,activated_at").eq("id",true).single());
    const old = release.report;
    if (b.previousSha !== old.profileSha) return json({error:"Profile advanced during refresh"},409);
    if (!/^[a-f0-9]{64}$/.test(b.profileSha ?? "") || !/^[a-f0-9]{64}$/.test(b.stateSha ?? "") || !dateValid(b.meta?.dateTo) || b.meta.dateTo <= (old.profileRefresh?.historyThrough ?? old.coverage.date_to)) return json({error:"Invalid history update"},400);
    for (const [path,sha] of [[`nar/profiles/${b.profileSha}.json.gz`,b.profileSha],[`nar/profile-state/${b.stateSha}.json.gz`,b.stateSha]]) {
     const object = checked(await admin.storage.from("baken-archive").download(path));
     if (object.size>16_000_000) return json({error:"History object too large"},413);
     const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256",await object.arrayBuffer()))].map(v=>v.toString(16).padStart(2,"0")).join("");
     if (digest !== sha) return json({error:"History checksum mismatch"},400);
    }
    const report = {...old,profileSha:b.profileSha,profileRefresh:{historyThrough:b.meta.dateTo,previousHistoryThrough:old.profileRefresh?.historyThrough ?? old.coverage.date_to,stateSha:b.stateSha,coefficientsUnchanged:true,meta:b.meta}};
    // Only the history pointer changes. The released coefficients and audit
    // coverage are retained verbatim; concurrent release changes are rejected.
    const update = checked(await admin.from("rein_nar_model_releases").update({report,activated_at:new Date().toISOString()}).eq("id",true).eq("report->>profileSha",b.previousSha).eq("activated_at",release.activated_at).select("id"));
    if (update.length!==1) return json({error:"Concurrent history update"},409);
    return json({published:true});
   }
   if (action === "nar-profile-upload") {
    if (typeof b.sha !== "string" || !/^[a-f0-9]{64}$/.test(b.sha)) return json({error:"Invalid profile"},400);
    if (b.kind !== undefined && !["profile","state"].includes(b.kind)) return json({error:"Invalid profile kind"},400);
    const prefix = b.kind === "state" ? "nar/profile-state" : "nar/profiles";
    const upload = checked(await admin.storage.from("baken-archive").createSignedUploadUrl(`${prefix}/${b.sha}.json.gz`,{upsert:true}));
    return json({signed_url:upload.signedUrl});
   }
   if (action === "import-nar-exchange-runs") {
    // 中央所属馬の地方での走り（8年分の保存結果から）。新しい行は足し、既にある行は通過順・騎手が空のときだけ埋める。
    const okText = (v: unknown, max: number) => v === null || (typeof v === "string" && v.length <= max);
    const okInt = (v: unknown) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 99);
    const rows = b.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 1000 || rows.some((r:any)=>!r || typeof r !== "object"
      || typeof r.race_id !== "string" || !/^\d{12}$/.test(r.race_id) || typeof r.horse_name !== "string" || !r.horse_name || r.horse_name.length > 40
      || !dateValid(r.race_date) || !okText(r.title,120) || !okText(r.course,40) || !okInt(r.field_size) || !okInt(r.finish) || !okInt(r.popularity)
      || !(r.corners === null || (typeof r.corners === "string" && /^\d{1,2}(?:-\d{1,2}){0,3}$/.test(r.corners))) || !okText(r.jockey,30)))
     return json({error:"Invalid rows"},400);
    const clean = rows.map((r:any)=>({race_id:r.race_id,horse_name:r.horse_name,race_date:r.race_date,title:r.title,course:r.course,field_size:r.field_size,finish:r.finish,popularity:r.popularity,corners:r.corners,jockey:r.jockey}));
    checked(await admin.from("rein_nar_runs").upsert(clean,{onConflict:"race_id,horse_name",ignoreDuplicates:true}));
    let filled = 0;
    const withExtras = clean.filter((r:any)=>r.corners || r.jockey);
    const ids = [...new Set(withExtras.map((r:any)=>r.race_id))];
    for (let i = 0; i < ids.length; i += 200) {
     const existing = checked(await admin.from("rein_nar_runs").select("race_id,horse_name,corners,jockey").in("race_id",ids.slice(i,i+200)));
     for (const e of existing as any[]) {
      const r = withExtras.find((x:any)=>x.race_id===e.race_id && x.horse_name===e.horse_name);
      if (!r) continue;
      const patch: Record<string,string> = {};
      if (!e.corners && r.corners) patch.corners = r.corners;
      if (!e.jockey && r.jockey) patch.jockey = r.jockey;
      if (!Object.keys(patch).length) continue;
      checked(await admin.from("rein_nar_runs").update({...patch,updated_at:new Date().toISOString()}).eq("race_id",e.race_id).eq("horse_name",e.horse_name));
      filled++;
     }
    }
    return json({received:clean.length,filled});
   }
   if (action !== "publish-nar-analysis") return json({error:"Forbidden action"},403);
   const serialized = JSON.stringify(b.report);
   if (typeof serialized !== "string" || serialized.length > 900_000 || !validNarAnalysis(b.report)) return json({error:"Invalid NAR analysis report"},400);
   if (b.report.profileSha) {
    if (!/^[a-f0-9]{64}$/.test(b.report.profileSha)) return json({error:"Invalid profile"},400);
    const object = checked(await admin.storage.from("baken-archive").download(`nar/profiles/${b.report.profileSha}.json.gz`));
    if (object.size > 16_000_000) return json({error:"Profile too large"},413);
    const digest = [...new Uint8Array(await crypto.subtle.digest("SHA-256",await object.arrayBuffer()))].map(v=>v.toString(16).padStart(2,"0")).join("");
    if (digest !== b.report.profileSha) return json({error:"Profile checksum mismatch"},400);
   }
   checked(await admin.from("rein_nar_analysis_snapshots").upsert({id:true,report:b.report,updated_at:new Date().toISOString()}));
   return json({published:true});
  }

  if (action === "publish-nar-analysis") return json({error:"GitHub analysis workflow required"},403);
  if (action === "nar-analysis" && who !== "production" && who !== "preview") return json({error:"REIN reader required"},403);
  if (["save","save-schedule","claim","release","run"].includes(action) && who !== "production") return json({error:"Production writer required"},403);

  if (action === "nar-analysis") {
   const analysis = checked(await admin.from("rein_nar_analysis_snapshots").select("report,updated_at").eq("id",true).maybeSingle());
   const active = checked(await admin.from("rein_nar_model_releases").select("report,activated_at").eq("id",true).maybeSingle());
   return json({analysis,active});
  }
  if (action === "jra-profile") {
   if (who !== "production" && who !== "preview") return json({error:"REIN reader required"},403);
   const model = checked(await admin.from("rein_model_versions").select("manifest_path,history_through,metrics").eq("status","ready").single());
   const sha = model.metrics?.historyRefresh?.profileSha;
   if (typeof sha !== "string" || !/^[a-f0-9]{64}$/.test(sha)) return json({signed_url:null});
   const path = model.manifest_path.replace(/manifest\.json$/, "history-profile.json.gz");
   if (!/^rein\/models\/v4\/rein-role-v4-[a-f0-9]{7,40}\/history-profile\.json\.gz$/.test(path)) return json({error:"Invalid profile path"},400);
   const download = checked(await admin.storage.from("baken-archive").createSignedUrl(path,600));
   return json({signed_url:download.signedUrl,sha,dateTo:model.history_through});
  }
  if (action === "nar-profile") {
   const release = checked(await admin.from("rein_nar_model_releases").select("report,activated_at").eq("id",true).maybeSingle());
   const analysis = release ? {report:release.report,updated_at:release.activated_at} : null;
   const sha = analysis?.report?.profileSha;
   if (!sha || !/^[a-f0-9]{64}$/.test(sha)) return json({analysis,signed_url:null});
   const download = checked(await admin.storage.from("baken-archive").createSignedUrl(`nar/profiles/${sha}.json.gz`,600));
   return json({analysis,signed_url:download.signedUrl});
  }
  if (action === "save") {
   const record = snapshotRecord(b.payload,b.preview === true);
   const saved = checked(await admin.rpc("rein_store_race_snapshot",{r:record}));
   summaryCache.clear();
   return json({saved});
  }
  if (action === "race-context") {
   if (typeof b.raceId !== "string" || !["jra","nar"].includes(b.league) || !(b.league === "nar" ? /^20\d{8}(?:0[1-9]|1[0-2])$/ : /^\d{8}(?:0[1-9]|1[0-2])$/).test(b.raceId)) return json({error:"Invalid race"},400);
   const targets = checked(await admin.from("rein_race_snapshots").select("race_id,race_date,payload,starts_at,slot").eq("race_id",b.raceId).in("slot",["live","preview"]).limit(2));
   const target = targets.find((s:any)=>s.slot === "live") ?? targets[0];
   if (!target) return json({error:"Snapshot unavailable"},404);
   const rows = checked(await admin.from("rein_race_snapshots").select("race_id,race_date,starts_at,captured_at,is_final,race:payload->race,horses:payload->horses,review:payload->review").eq("race_date",target.race_date).eq("slot","live").like("race_id",b.raceId.slice(0,-2)+"%").lt("race_id",b.raceId).order("race_id").limit(11));
   return json({
    target:{raceId:target.race_id,date:target.race_date,course:target.payload.race.course,startsAt:target.starts_at?Date.parse(target.starts_at):null,horses:target.payload.horses.map((h:any)=>({number:h.number,horseId:h.horseId,name:h.name}))},
    races:rows.map((r:any)=>({raceId:r.race_id,date:r.race_date,title:r.race?.title??"",course:r.race?.course??"",condition:r.race?.condition??"未取得",startsAt:r.starts_at?Date.parse(r.starts_at):null,capturedAt:r.captured_at,isFinished:r.is_final&&r.review?.isFinished===true,horses:(r.horses??[]).map((h:any)=>({number:h.number,gate:h.gate,style:h.style,popularity:h.popularity})),finishers:(r.review?.finishers??[]).map((f:any)=>({number:f.number,finish:f.finish,popularity:f.popularity,odds:f.odds}))})),
   });
  }
  if (action === "read") {
   if (!raceIdValid(b.raceId)||!["live","preview","prestart"].includes(b.slot)) return json({error:"Invalid race"},400);
   const snapshot = checked(await admin.from("rein_race_snapshots").select("payload,generated_at,starts_at,is_final,slot,captured_at").eq("race_id",b.raceId).eq("slot",b.slot).maybeSingle());
   return json({snapshot});
  }
  if (action === "metas") {
   if (!dateValid(b.date)) return json({error:"Invalid date"},400);
   const snapshots = checked(await admin.from("rein_race_snapshots").select("race_id,slot,generated_at,starts_at,is_final,captured_at").eq("race_date",b.date).in("slot",["live","preview"]));
   return json({snapshots});
  }
  if (action === "schedule" || action === "save-schedule") {
   if (!dateValid(b.date)) return json({error:"Invalid date"},400);
   const league = b.league ?? "jra";
   if (!["jra","nar"].includes(league)) return json({error:"Invalid league"},400);
   if (action === "schedule") return json({schedule:checked(await admin.from("rein_schedule_snapshots").select("payload,generated_at").eq("race_date",b.date).eq("league",league).maybeSingle())});
   if (!Array.isArray(b.payload?.venues)||b.payload.venues.some((v:any)=>!Array.isArray(v.races)||v.races.some((r:any)=>!raceIdValid(r.raceId)))) return json({error:"Invalid schedule"},400);
   checked(await admin.from("rein_schedule_snapshots").upsert({race_date:b.date,league,payload:b.payload,generated_at:new Date().toISOString()}));
   return json({saved:true});
  }
  if (action === "calendar") {
   if ((who !== "production" && who !== "preview") || !dateValid(b.from) || !dateValid(b.to) || b.from > b.to || Date.parse(b.to)-Date.parse(b.from) > 32*86400_000 || !["jra","nar"].includes(b.league)) return json({error:"Invalid calendar range"},400);
   const schedules = checked(await admin.from("rein_schedule_snapshots").select("race_date,payload,generated_at").eq("league",b.league).gte("race_date",b.from).lte("race_date",b.to).order("race_date"));
   return json({schedules});
  }
  if (action === "performance") {
   // Read-only: saved pre-start predictions joined with the final live result for one league and date range.
   if ((who !== "production" && who !== "preview") || !["jra","nar"].includes(b.league) || !dateValid(b.from) || !dateValid(b.to) || b.from > b.to || Date.parse(b.to)-Date.parse(b.from) > 92*86400_000) return json({error:"Invalid performance range"},400);
   const idPattern = "_".repeat(b.league === "nar" ? 12 : 10);
   const prestart: any[] = [];
   for (let offset = 0; ; offset += 1000) {
    const page = checked(await admin.from("rein_race_snapshots").select("race_id,race_date,generated_at,picks:payload->picks,tickets:payload->tickets,ticketStatus:payload->evaluation->>tickets,title:payload->race->>title").eq("slot","prestart").like("race_id",idPattern).gte("race_date",b.from).lte("race_date",b.to).order("race_id").range(offset,offset+999));
    prestart.push(...page);
    if (page.length < 1000 || prestart.length >= 5000) break;
   }
   const outcomes = new Map<string, any>();
   for (let i = 0; i < prestart.length; i += 200) {
    const ids = prestart.slice(i,i+200).map((r:any)=>r.race_id);
    const rows = checked(await admin.from("rein_race_snapshots").select("race_id,is_final,finished:payload->review->isFinished,finishers:payload->review->finishers,payouts:payload->review->payouts,scratched:payload->scratched").eq("slot","live").in("race_id",ids));
    for (const row of rows) outcomes.set(row.race_id,row);
   }
   const number = (pick:any) => Number.isInteger(pick?.number) ? pick.number : null;
   return json({races:prestart.map((r:any)=>{
    const o = outcomes.get(r.race_id);
    const final = !!o?.is_final && o?.finished === true;
    return {
     raceId:r.race_id,date:r.race_date,title:r.title??"",generatedAt:r.generated_at,
     picks:r.picks?.status === "ready" ? {main:number(r.picks.main),rival:number(r.picks.rival),longshot:number(r.picks.longshot)} : null,
     tickets:r.ticketStatus === "ready" && Array.isArray(r.tickets) ? r.tickets.map((t:any)=>({type:t.type,tiers:(t.tiers??[]).map((x:any)=>({group:x.group,selections:Array.isArray(x.selections)?x.selections:[]}))})) : null,
     final,
     finishers:final && Array.isArray(o.finishers) ? o.finishers.map((f:any)=>({number:f.number,finish:f.finish})) : [],
     payouts:final && Array.isArray(o.payouts) ? o.payouts.map((p:any)=>({type:p.type,selection:p.selection,payout:p.payout})) : [],
     scratched:Array.isArray(o?.scratched) ? o.scratched.length : 0,
    };
   })});
  }
  if (action === "entries") {
   // Read-only: runners (horse and jockey identifiers only) for every saved race on one date.
   if ((who !== "production" && who !== "preview") || !["jra","nar"].includes(b.league) || !dateValid(b.date)) return json({error:"Invalid entries request"},400);
   const rows = checked(await admin.from("rein_race_snapshots").select("race_id,slot,title:payload->race->>title,start:payload->race->>start,horses:payload->horses").eq("race_date",b.date).in("slot",["live","preview"]).like("race_id","_".repeat(b.league === "nar" ? 12 : 10)).order("race_id").limit(800));
   const byRace = new Map<string, any>();
   for (const row of rows) if (!byRace.has(row.race_id) || row.slot === "live") byRace.set(row.race_id,row);
   return json({races:[...byRace.values()].map((r:any)=>({raceId:r.race_id,title:r.title??"",start:r.start??"",horses:(Array.isArray(r.horses)?r.horses:[]).map((h:any)=>({number:h.number,name:typeof h.name==="string"?h.name:"",horseId:typeof h.horseId==="string"?h.horseId:null,jockey:typeof h.jockey==="string"?h.jockey:"",jockeyId:typeof h.jockeyId==="string"?h.jockeyId:null}))}))});
  }
  if (action === "nar-runs") {
   // Read-only: 地方の出走記録（rein_nar_runs）を、中央の出走馬の名前から引く。近走・通過順の補足用。
   if ((who !== "production" && who !== "preview") || !dateValid(b.before) || !Array.isArray(b.names) || b.names.length < 1 || b.names.length > 18 || b.names.some((n:unknown)=>typeof n!=="string"||!n||n.length>40)) return json({error:"Invalid nar-runs request"},400);
   const runs = checked(await admin.rpc("rein_nar_runs_for",{p_names:b.names,p_before:b.before}));
   return json({runs});
  }
  if (action === "history") {
   if (!raceIdValid(b.raceId)) return json({error:"Invalid race"},400);
   const league=b.league??"jra";
   if(!["jra","nar"].includes(league)||(league==="nar")!==(b.raceId.length===12))return json({error:"Invalid league"},400);
   const [rows,outcome] = await Promise.all([
    admin.from("rein_prediction_history").select("entry").eq("race_id",b.raceId).order("generated_at").limit(1000),
    admin.from("rein_race_outcomes").select("roster,finishers").eq("race_id",b.raceId).maybeSingle()
   ]);
   const result = checked(outcome);
   const entries = checked(rows).map((r:any)=>({...r.entry,...(result?.finishers && result.roster===r.entry.roster?{finishers:result.finishers}:{})}));
   if (!summaryCache.has(league) || summaryCache.get(league)!.until < Date.now()) summaryCache.set(league,{value:checked(await admin.rpc("rein_area_journal_summary",{p_league:league})),until:Date.now()+300_000});
   return json({entries,scope:"server",league,...(summaryCache.get(league)!.value as object)});
  }
  if (action === "claim") {
   if (typeof b.key!=="string"||!(/^(?:cron:|race:)/.test(b.key))) return json({error:"Invalid key"},400);
   const token = checked(await admin.rpc("rein_acquire_capture",{p_key:b.key,p_ttl:Math.min(300,Math.max(10,Number(b.ttl)||180))}));
   return json({acquired:!!token,token});
  }
  if (action === "release") {
   if (typeof b.key!=="string" || typeof b.token!=="string") return json({error:"Invalid lease"},400);
   checked(await admin.from("rein_capture_leases").delete().eq("key",b.key).eq("token",b.token));
   return json({ok:true});
  }
  if (action === "run") {
   if (!b.summary || JSON.stringify(b.summary).length>50_000) return json({error:"Invalid summary"},400);
   checked(await admin.from("rein_capture_runs").insert({summary:b.summary}));
   // Operational logs expire after 31 days; predictions and results are retained.
   checked(await admin.from("rein_capture_runs").delete().lt("checked_at",new Date(Date.now()-31*86400_000).toISOString()));
   return json({ok:true});
  }
  return json({error:"Unknown action"},400);
 } catch(error) {
  console.error("REIN snapshot operation failed",error instanceof Error ? error.message : "unknown");
  return json({error:"Snapshot operation failed"},500);
 }
});
