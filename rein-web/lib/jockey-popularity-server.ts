// 騎手×人気別の単勝・複勝回収率（中央）。Supabase rein_jockey_popularity_stats をサーバーだけが読む。
import {NextResponse} from 'next/server';
import {getCache} from '@vercel/functions';
import {SUPABASE_URL} from './supabase/config';
import type {PopularityPeriod,PopularityRow} from './jockey-reference';

export type JockeyReturnsData={periods:Record<PopularityPeriod,{dateFrom:string;dateTo:string}|null>;jockeys:Array<{id:string;name:string;rows:Partial<Record<PopularityPeriod,PopularityRow[]>>}>};
type StatRow={period:PopularityPeriod;jockey_id:string;jockey_name:string;popularity:number;starts:number;wins:number;top2:number;top3:number;win_return:number;place_return:number;date_from:string;date_to:string};
const cache=getCache({namespace:'rein-jockey-returns-v1'});
const serviceKey=()=>process.env.SUPABASE_SERVICE_ROLE_KEY||process.env.SUPABASE_SECRET_KEY||'';
const PAGE=1000;

export async function readPopularityStats(filter=''):Promise<StatRow[]>{
 const key=serviceKey();if(!key)throw new Error('service key missing');
 const rows:StatRow[]=[];
 for(let offset=0;offset<20*PAGE;offset+=PAGE){
  const query=`league=eq.jra${filter}&select=period,jockey_id,jockey_name,popularity,starts,wins,top2,top3,win_return,place_return,date_from,date_to&order=period,jockey_id,popularity&limit=${PAGE}&offset=${offset}`;
  const response=await fetch(`${SUPABASE_URL}/rest/v1/rein_jockey_popularity_stats?${query}`,{cache:'no-store',signal:AbortSignal.timeout(8000),headers:{apikey:key,authorization:`Bearer ${key}`}});
  if(!response.ok)throw new Error(`popularity stats ${response.status}`);
  const page=await response.json() as StatRow[];rows.push(...page);if(page.length<PAGE)break;
 }
 return rows;
}
export const toRow=(r:StatRow):PopularityRow=>[r.popularity,r.starts,r.wins,r.top2,r.top3,Number(r.win_return),Number(r.place_return)];

export function jockeyReturns(rows:StatRow[]):JockeyReturnsData{
 const periods:JockeyReturnsData['periods']={all:null,'3y':null},byId=new Map<string,JockeyReturnsData['jockeys'][number]>();
 for(const r of rows){
  periods[r.period]??={dateFrom:r.date_from,dateTo:r.date_to};
  const j=byId.get(r.jockey_id)??{id:r.jockey_id,name:r.jockey_name,rows:{}};(j.rows[r.period]??=[]).push(toRow(r));byId.set(r.jockey_id,j);
 }
 const total=(j:JockeyReturnsData['jockeys'][number])=>(j.rows.all??[]).reduce((s,r)=>s+r[1],0);
 return {periods,jockeys:[...byId.values()].sort((a,b)=>total(b)-total(a))};
}

export async function jockeyReturnsResponse(){
 const headers={'cache-control':'private, no-store'};
 try{
  let data=await cache.get('jra').catch(()=>null) as JockeyReturnsData|null;
  if(!data){data=jockeyReturns(await readPopularityStats());if(data.jockeys.length)await cache.set('jra',data,{ttl:3*3600}).catch(()=>{});}
  return NextResponse.json(data,{headers});
 }catch{return NextResponse.json({error:'騎手の人気別回収率を取得できませんでした'},{status:503,headers});}
}
