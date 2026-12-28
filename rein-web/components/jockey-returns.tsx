"use client";

import {useEffect,useMemo,useState} from 'react';
import {returnRate,type PopularityPeriod,type PopularityRow} from '@/lib/jockey-reference';
import type {JockeyReturnsData} from '@/lib/jockey-popularity-server';

const pct=(v:number|null)=>v==null?'—':`${Math.round(v*100)}%`;
const rate=(n:number,d:number)=>d?`${(n/d*100).toFixed(1)}%`:'—';
const hot=(v:number|null)=>v!=null&&v>=1?'font-bold text-amber-200':'';
const POPULARITIES=Array.from({length:18},(_,i)=>i+1);
const clean=(s:string)=>s.replace(/\s+/g,'');

// 中央の騎手全員の、人気ごとの単勝・複勝回収率。騎手で見る／人気で見る（全騎手の並べ替え）。
export function JockeyReturns({initialQuery=''}:{initialQuery?:string}){
 const [data,setData]=useState<JockeyReturnsData|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 const [period,setPeriod]=useState<PopularityPeriod>('all'),[view,setView]=useState<'jockey'|'popularity'>(initialQuery?'jockey':'popularity');
 const [query,setQuery]=useState(initialQuery),[selected,setSelected]=useState(''),[popularity,setPopularity]=useState(1),[minimum,setMinimum]=useState(30),[sort,setSort]=useState<'win'|'place'|'starts'>('win');
 useEffect(()=>{const c=new AbortController();setError(false);fetch('/api/analyze/jockey-popularity',{signal:c.signal}).then(async r=>{if(!r.ok)throw new Error('Unavailable');return r.json() as Promise<JockeyReturnsData>;}).then(d=>{if(!Array.isArray(d.jockeys))throw new Error('Invalid');setData(d);}).catch(()=>{if(!c.signal.aborted)setError(true);});return()=>c.abort();},[retry]);
 const info=data?.periods[period];
 const matches=useMemo(()=>data?.jockeys.filter(j=>!query.trim()||clean(j.name).includes(clean(query))).slice(0,60)??[],[data,query]);
 const jockey=data?.jockeys.find(j=>j.id===selected)??(query.trim()?matches[0]:undefined);
 const ranking=useMemo(()=>{
  if(!data)return [];
  const list=data.jockeys.map(j=>({j,row:j.rows[period]?.find(r=>r[0]===popularity)})).filter((x):x is {j:typeof x.j;row:PopularityRow}=>!!x.row&&x.row[1]>=minimum);
  const key=(r:PopularityRow)=>sort==='starts'?r[1]:returnRate(r,sort)??0;
  return list.sort((a,b)=>key(b.row)-key(a.row)||b.row[1]-a.row[1]);
 },[data,period,popularity,minimum,sort]);
 const totals=useMemo(()=>{
  if(!data)return null;let n=0,w=0,p=0;for(const j of data.jockeys)for(const r of j.rows[period]??[])if(r[0]===popularity){n+=r[1];w+=r[5];p+=r[6];}
  return n?{n,win:w/n/100,place:p/n/100}:null;
 },[data,period,popularity]);
 const button=(on:boolean)=>`min-h-11 rounded-lg border px-3 text-sm ${on?'border-amber-300 bg-amber-300/20 text-amber-100':'border-slate-600 text-slate-300'}`;
 return <main className="mx-auto min-h-screen max-w-5xl px-4 py-6 text-slate-100">
  <a href="/jra" className="text-sm text-cyan-200 underline">← 中央のレース画面へ</a>
  <h1 className="mt-3 text-2xl font-bold">騎手の人気別 単勝・複勝回収率（中央）</h1>
  <p className="mt-2 text-sm leading-6 text-slate-300">中央で騎乗した騎手全員（短期免許・地方所属を含む）について、1〜18番人気ごとに「その人気で乗ったとき、単勝・複勝を100円ずつ買い続けたら何円戻ったか」を出しています。</p>
  <div className="mt-4 flex flex-wrap items-center gap-2">
   <div role="group" aria-label="集計期間" className="flex gap-1">{([['all','約5年'],['3y','直近3年']] as const).map(([k,l])=><button key={k} type="button" aria-pressed={period===k} onClick={()=>setPeriod(k)} className={button(period===k)}>{l}</button>)}</div>
   <div role="group" aria-label="見方" className="flex gap-1">{([['popularity','人気で見る（全騎手）'],['jockey','騎手で見る']] as const).map(([k,l])=><button key={k} type="button" aria-pressed={view===k} onClick={()=>setView(k)} className={button(view===k)}>{l}</button>)}</div>
  </div>
  <p className="mt-2 text-xs leading-5 text-slate-400">{info?`期間：${info.dateFrom}〜${info.dateTo}。`:''}人気は確定人気、払戻は JRA の確定払戻。その日の結果は夜に取り込み、翌日に反映します。障害レースは除きます。全騎手・全馬の平均は単勝・複勝とも約70%。騎乗数が少ないと少しの的中で大きく動くので、30騎乗未満は参考にとどめてください。過去の結果で、これからも続くとは限りません。</p>
  {error?<p role="status" className="mt-6 text-sm text-amber-200">回収率を読み込めませんでした。<button type="button" onClick={()=>setRetry(v=>v+1)} className="ml-2 min-h-10 underline">再読み込み</button></p>:!data?<p role="status" className="mt-6 text-sm text-slate-400">読み込み中…</p>:view==='popularity'?<section className="mt-5">
   <div className="flex flex-wrap gap-2">
    <label className="flex items-center gap-2 text-sm">人気<select aria-label="人気" value={popularity} onChange={e=>setPopularity(Number(e.target.value))} className="min-h-11 rounded-lg border border-slate-600 bg-panel-2 px-2">{POPULARITIES.map(p=><option key={p} value={p}>{p}番人気</option>)}</select></label>
    <label className="flex items-center gap-2 text-sm">並べ替え<select aria-label="並べ替え" value={sort} onChange={e=>setSort(e.target.value as typeof sort)} className="min-h-11 rounded-lg border border-slate-600 bg-panel-2 px-2"><option value="win">単勝回収率順</option><option value="place">複勝回収率順</option><option value="starts">騎乗数順</option></select></label>
    <label className="flex items-center gap-2 text-sm">騎乗数<select aria-label="最低騎乗数" value={minimum} onChange={e=>setMinimum(Number(e.target.value))} className="min-h-11 rounded-lg border border-slate-600 bg-panel-2 px-2">{[1,10,30,50,100].map(n=><option key={n} value={n}>{n===1?'すべて':`${n}騎乗以上`}</option>)}</select></label>
   </div>
   {totals?<p className="mt-3 text-xs text-slate-400">{popularity}番人気の全騎手平均：単勝 {pct(totals.win)}・複勝 {pct(totals.place)}（{totals.n.toLocaleString()}騎乗）</p>:null}
   <div data-no-swipe style={{overscrollBehaviorX:"contain",touchAction:"pan-x pan-y pinch-zoom"}} className="mt-3 overflow-x-auto rounded-xl border border-slate-700"><table className="w-full min-w-[620px] text-left text-sm"><caption className="p-3 text-left font-bold">{popularity}番人気の騎手別成績（{ranking.length}人）</caption><thead className="bg-panel-2 text-xs"><tr>{['騎手','単勝回収率','複勝回収率','騎乗 / 1・2・3着','勝率','3着内率'].map(t=><th key={t} scope="col" className="whitespace-nowrap p-3">{t}</th>)}</tr></thead><tbody>{ranking.map(({j,row},i)=>{const w=returnRate(row,'win'),p=returnRate(row,'place');return <tr key={j.id} className="border-t border-slate-700"><th scope="row" className="whitespace-nowrap p-3"><span className="mr-2 text-xs text-slate-400">{i+1}</span><button type="button" onClick={()=>{setSelected(j.id);setQuery(j.name);setView('jockey');}} className="min-h-10 text-left text-cyan-200 underline">{j.name}</button>{row[1]<30?<p className="text-xs text-amber-200">少数・参考</p>:null}</th><td className={`p-3 ${hot(w)}`}>{pct(w)}</td><td className={`p-3 ${hot(p)}`}>{pct(p)}</td><td className="whitespace-nowrap p-3">{row[1]}騎乗 / {row[2]}・{row[3]-row[2]}・{row[4]-row[3]}</td><td className="p-3">{rate(row[2],row[1])}</td><td className="p-3">{rate(row[4],row[1])}</td></tr>;})}</tbody></table>{!ranking.length?<p className="p-4 text-sm text-slate-400">条件に合う騎手がいません。</p>:null}</div>
  </section>:<section className="mt-5">
   <input type="search" aria-label="騎手名で検索" placeholder="騎手名で検索（例：川田）" value={query} onChange={e=>{setQuery(e.target.value);setSelected('');}} className="min-h-11 w-full rounded-lg border border-slate-600 bg-panel-2 px-3 text-sm sm:max-w-sm"/>
   {query.trim()&&matches.length>1?<div className="mt-2 flex flex-wrap gap-2">{matches.slice(0,20).map(j=><button key={j.id} type="button" onClick={()=>setSelected(j.id)} className={button(jockey?.id===j.id)}>{j.name}</button>)}</div>:null}
   {!jockey?<p className="mt-4 text-sm text-slate-400">{query.trim()?'該当する騎手がいません。':'騎手名を入れると、1〜18番人気の成績が出ます。'}</p>:<JockeyTable name={jockey.name} rows={jockey.rows[period]??[]}/>}
  </section>}
 </main>;
}

function JockeyTable({name,rows}:{name:string;rows:PopularityRow[]}){
 const total=rows.reduce((s,r)=>({n:s.n+r[1],w:s.w+r[2],t:s.t+r[4],wr:s.wr+r[5],pr:s.pr+r[6]}),{n:0,w:0,t:0,wr:0,pr:0});
 return <div data-no-swipe style={{overscrollBehaviorX:"contain",touchAction:"pan-x pan-y pinch-zoom"}} className="mt-4 overflow-x-auto rounded-xl border border-slate-700"><table className="w-full min-w-[620px] text-left text-sm"><caption className="p-3 text-left font-bold">{name}の人気別成績</caption><thead className="bg-panel-2 text-xs"><tr>{['人気','単勝回収率','複勝回収率','騎乗 / 1・2・3着','勝率','3着内率'].map(t=><th key={t} scope="col" className="whitespace-nowrap p-3">{t}</th>)}</tr></thead><tbody>{rows.map(r=>{const w=returnRate(r,'win'),p=returnRate(r,'place');return <tr key={r[0]} className="border-t border-slate-700"><th scope="row" className="whitespace-nowrap p-3">{r[0]}番人気{r[1]<30?<p className="text-xs text-amber-200">少数・参考</p>:null}</th><td className={`p-3 ${hot(w)}`}>{pct(w)}</td><td className={`p-3 ${hot(p)}`}>{pct(p)}</td><td className="whitespace-nowrap p-3">{r[1]}騎乗 / {r[2]}・{r[3]-r[2]}・{r[4]-r[3]}</td><td className="p-3">{rate(r[2],r[1])}</td><td className="p-3">{rate(r[4],r[1])}</td></tr>;})}
 <tr className="border-t-2 border-slate-500 bg-panel-2"><th scope="row" className="p-3">全体</th><td className="p-3">{total.n?`${Math.round(total.wr/total.n)}%`:'—'}</td><td className="p-3">{total.n?`${Math.round(total.pr/total.n)}%`:'—'}</td><td className="p-3">{total.n}騎乗</td><td className="p-3">{rate(total.w,total.n)}</td><td className="p-3">{rate(total.t,total.n)}</td></tr></tbody></table>{!rows.length?<p className="p-4 text-sm text-slate-400">この期間の騎乗がありません。</p>:null}<p className="p-3 text-xs text-slate-400">100%以上は太字。回収率＝払戻の合計÷購入額（各100円）。</p></div>;
}
