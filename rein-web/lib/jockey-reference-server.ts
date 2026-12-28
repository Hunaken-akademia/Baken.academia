import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
import {NextRequest,NextResponse} from 'next/server';
import {getCache} from '@vercel/functions';
import {SUPABASE_URL} from './supabase/config';
import {matchJockey,matchJockeyId,type JockeyReference,type PopularityPeriod,type PopularityRow,type PopularityStats} from './jockey-reference';
const profiles=new Map<string,Promise<JockeyReference>>();
function load(league:'jra'|'nar'){
 let value=profiles.get(league);if(!value){value=readFile(path.join(process.cwd(),'data',`${league}-jockey-reference.json.gz.b64`),'utf8').then(raw=>JSON.parse(gunzipSync(Buffer.from(raw.trim(),'base64'),{maxOutputLength:30_000_000}).toString('utf8')) as JockeyReference);profiles.set(league,value);value.catch(()=>profiles.delete(league));}return value;
}

// 騎手×人気別の単勝・複勝回収率（Supabase rein_jockey_popularity_stats、サーバーだけが読む）。
type StatRow={period:PopularityPeriod;jockey_id:string;popularity:number;starts:number;wins:number;top2:number;top3:number;win_return:number;place_return:number;date_from:string;date_to:string};
const popularityCache=getCache({namespace:'rein-jockey-popularity-v1'});
const serviceKey=()=>process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||'';
async function popularityRows(league:'jra'|'nar',ids:string[]):Promise<StatRow[]>{
 const key=`${league}:${[...ids].sort().join(',')}`;
 const saved=await popularityCache.get(key).catch(()=>null) as StatRow[]|null;if(saved)return saved;
 const service=serviceKey();if(!service)throw new Error('service key missing');
 const query=`league=eq.${league}&jockey_id=in.(${ids.join(',')})&select=period,jockey_id,popularity,starts,wins,top2,top3,win_return,place_return,date_from,date_to&limit=2000`;
 const response=await fetch(`${SUPABASE_URL}/rest/v1/rein_jockey_popularity_stats?${query}`,{cache:'no-store',signal:AbortSignal.timeout(8000),headers:{apikey:service,authorization:`Bearer ${service}`}});
 if(!response.ok)throw new Error(`popularity stats ${response.status}`);
 const rows=await response.json() as StatRow[];await popularityCache.set(key,rows,{ttl:6*3600}).catch(()=>{});return rows;
}
export function popularityStats(rows:StatRow[],numberToId:Record<string,string|null>):PopularityStats{
 const periods:PopularityStats['periods']={all:null,'3y':null},byId=new Map<string,Partial<Record<PopularityPeriod,PopularityRow[]>>>();
 for(const r of rows){
  periods[r.period]??={dateFrom:r.date_from,dateTo:r.date_to};
  const entry=byId.get(r.jockey_id)??{};(entry[r.period]??=[]).push([r.popularity,r.starts,r.wins,r.top2,r.top3,Number(r.win_return),Number(r.place_return)]);byId.set(r.jockey_id,entry);
 }
 for(const entry of byId.values())for(const list of Object.values(entry))list?.sort((a,b)=>a[0]-b[0]);
 return {periods,byNumber:Object.fromEntries(Object.entries(numberToId).map(([number,id])=>[number,id?byId.get(id)??{}:{}]))};
}

export async function jockeyReferenceRequest(request:NextRequest,league:'jra'|'nar'){
 const headers={'cache-control':'private, no-store'};
 try{
  if(Number(request.headers.get('content-length')??0)>10000)return NextResponse.json({error:'入力が大きすぎます'},{status:400,headers});
  const text=await request.text();if(text.length>10000)throw new Error('Invalid input');
  const {riders}=JSON.parse(text);if(!Array.isArray(riders)||riders.length>18||!riders.every(r=>Number.isInteger(r.number)&&r.number>=1&&r.number<=18&&(r.id===undefined||typeof r.id==='string'&&/^\d{1,12}$/.test(r.id))&&typeof r.name==='string'&&r.name.length<=80))return NextResponse.json({error:'入力が正しくありません'},{status:400,headers});
  const reference=await load(league);
  let popularity:PopularityStats|null=null;
  if(league==='jra'){
   // 回収率が取れなくても騎手の条件別成績はそのまま返す
   const numberToId=Object.fromEntries(riders.map(r=>[String(r.number),matchJockeyId(reference,r.id,r.name)])) as Record<string,string|null>;
   const ids=[...new Set(Object.values(numberToId).filter((id):id is string=>!!id&&/^\d{1,12}$/.test(id)))];
   if(ids.length)popularity=await popularityRows(league,ids).then(rows=>popularityStats(rows,numberToId)).catch(()=>null);
  }
  return NextResponse.json({meta:reference.meta,profiles:Object.fromEntries(riders.map(r=>[String(r.number),matchJockey(reference,r.id,r.name)])),popularity},{headers});
 }catch{return NextResponse.json({error:'騎手の条件別履歴を取得できませんでした'},{status:503,headers});}
}
