import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
function moduleUrl(file, replacements=[]){let s=readFileSync(new URL(file,import.meta.url),'utf8');for(const [a,b]of replacements)s=s.replace(a,b);const code=ts.transpileModule(s,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;return 'data:text/javascript;base64,'+Buffer.from(code).toString('base64');}
async function load(file, replacements=[]){return import(moduleUrl(file,replacements));}
const validationUrl=moduleUrl('../lib/nar-validation.ts',[[/from "\.\/marks"/,`from ${JSON.stringify(moduleUrl('../lib/marks.ts'))}`]]);
const {narReferenceSignals,narConditionKey}=await import(validationUrl);
const {narRaceKey,narUrl,narScheduleIndexUrl,narVenueCodes,parseNarSchedule,parseNarCard,parseNarResult}=await load('../lib/nar-source.ts');
const {narHistoryInputs,narJockeyFactors,narPedigreeFactors,narRank,validateNarModel}=await load('../lib/nar-model.ts',[[/import \{ serverData \} from "\.\/server-snapshots";/,'const serverData=()=>{throw new Error("No network in ranker tests")};'],[/from "\.\/nar-validation"/,`from ${JSON.stringify(validationUrl)}`],[/from "\.\/lineage"/,`from ${JSON.stringify(moduleUrl('../lib/lineage.ts'))}`]]);
const {expireNarReleaseMetas}=await load('../lib/nar-release.ts');
const entry=(number,gate,info='',market='',weight='470<br>(-2)')=>`<tr class="tBorder">${gate?`<td class="courseNum course_0${gate}">${gate}</td>`:''}<td class="horseNum">${number}</td><a class="horseName" href="/HorseMarkInfo?k_lineageLoginCode=${number}">馬${number}</a><a class="jockeyName" href="/RiderMark?k_riderLicenseNo=2">騎手（所属）</a><td class="odds_weight">${market}</td><table><tr><td>全</td><td>10-9-8-7</td></tr></table><td class="odds_weight">${weight}</td><td>1:12.3　2-3-4　38.5</td><td class="info">${info}</td></tr>`;
const card=(entries)=>`<h4>2026年9月28日（月） 船 橋 第1競走 14:40発走</h4><section class="raceTitle"><h3>出走表テスト</h3><ul class="dataArea"><li>ダート 1200ｍ（左） 天候：晴 馬場：良</li></ul></section><section class="cardTable"><table>${entries}</table></section>`;
test('NAR identity validates dates/venue, cannot overlap Yahoo JRA IDs',()=>{
 assert.equal(narRaceKey('2606040911'),null);assert.equal(narRaceKey('202613281901'),null);assert.equal(narRaceKey('202602311901'),null);assert.equal(narRaceKey('202609289901'),null);assert.equal(narRaceKey('202609281913'),null);
 assert.deepEqual(narRaceKey('202609281901'),{date:'2026-09-28',code:'19',number:1,venue:'船橋'});
 assert.equal(new URL(narUrl('DebaTable','2026-09-28','03',1)).searchParams.get('k_babaCode'),'3');
});
test('schedule excludes adjacent-date links and respects venue namespace',()=>{
 const html='<title>TodayRaceInfo</title><a href="/KeibaWeb/TodayRaceInfo/RaceList?k_raceDate=2026%2F09%2F28&amp;k_babaCode=19">船橋</a><a href="/KeibaWeb/TodayRaceInfo/RaceList?k_raceDate=2026%2F09%2F27&amp;k_babaCode=11">水沢</a>';
 assert.deepEqual(narVenueCodes(html,'2026-09-28'),['19']);assert.throws(()=>narVenueCodes('<title>エラー</title>','2026-09-28'));
 const schedule=parseNarSchedule('<tr class="data"><td>1R</td><td>14:40</td><td></td><td></td><td>テスト</td><td>左1200m</td></tr>','2026-09-28','19');
 assert.equal(schedule.races[0].raceId,'202609281901');assert.equal(schedule.races[0].status,'発売前');
});
test('historical schedules use the monthly calendar and accept official href spacing',()=>{
 const now=Date.parse('2026-10-02T10:00:00Z');
 const past=new URL(narScheduleIndexUrl('2026-07-01',now));
 assert.equal(past.pathname,'/KeibaWeb/MonthlyConveneInfo/MonthlyConveneInfoTop');
 assert.equal(past.searchParams.get('k_year'),'2026');assert.equal(past.searchParams.get('k_month'),'7');
 assert.match(narScheduleIndexUrl('2026-10-02',now),/TodayRaceInfoTop/);
 assert.match(narScheduleIndexUrl('2026-10-03',now),/TodayRaceInfoTop/);
 const month='<a href="/MonthlyConveneInfoTop">日程</a><option value="2026" selected>2026</option><p>7月</p><a href= "/KeibaWeb/TodayRaceInfo/RaceList?k_raceDate=2026%2F07%2F01&amp;k_babaCode=36">門別</a><a href= "/KeibaWeb/TodayRaceInfo/RaceList?k_raceDate=2026%2F07%2F02&amp;k_babaCode=19">船橋</a>';
 assert.deepEqual(narVenueCodes(month,'2026-07-01'),['36']);
 assert.deepEqual(narVenueCodes(month,'2026-07-03'),[]);
 assert.throws(()=>narVenueCodes(month,'2026-06-01'));
});
test('nested card, rowspan gates, missing markets, scratches and real passing cells',()=>{
 const r=parseNarCard(card(entry(1,7,'','<span>3.4</span> (2人気)')+entry(2,0)+entry(3,8,'出走取消')),'202609281901');
 assert.equal(r.horses.length,2);assert.equal(r.horses[1].gate,7);assert.equal(r.horses[0].odds,3.4);assert.equal(r.horses[1].odds,null);assert.equal(r.horses[1].popularity,0);assert.equal(r.horses[0].weightChange,-2);
 assert.deepEqual(r.horses[0].mapPositions,['2-3-4']);assert.deepEqual(r.scratched,[{number:3,name:'馬3'}]);assert.equal(r.race.startsAt,Date.parse('2026-09-28T14:40:00+09:00'));
 assert.throws(()=>parseNarCard(card(entry(1,1)+entry(1,1)),'202609281901'));
 assert.throws(()=>parseNarCard(card(entry(1,1)),'202609281902'));
 assert.throws(()=>parseNarCard(card(entry(1,1)),'202509281901'));
 assert.throws(()=>parseNarCard(card(entry(1,1)),'202609281101'));
});
test('first-time starters keep body weight when NAR publishes no change',()=>{
 const r=parseNarCard(card(entry(1,1,'','<span>2.5</span> (1人気)','447')),'202609281901');
 assert.equal(r.horses[0].weight,447);assert.equal(r.horses[0].weightChange,undefined);
});
test('card keeps today\'s jockey record on this horse and the sire line',()=>{
 // Trimmed from the official 2026-10-21 Mombetsu 12R card (シーテープ / 服部茂 3-2-1-1).
 const ride=(mark,record)=>`<td>${mark} 54.0　${record}</td>`;
 const lineage=(sire,dam,damSire)=>`<tr><td colspan="3">良1:49.7</td></tr><tr><td colspan="3">${sire}</td><td colspan="1"><a href="/TrainerMark?k_trainerLicenseNo=9">調教師</a></td></tr><tr><td colspan="3">${dam}</td></tr><tr><td colspan="3">（${damSire}）</td></tr>`;
 const r=parseNarCard(card(entry(1,1).replace('<td class="info">',ride('','3-2-1-1')+lineage('フリオーソ','フクシマブリリオ','モンテロッソ')+'<td class="info">')
  +entry(2,2).replace('<td class="info">',ride('☆','0-0-0-0')+lineage('St Mark&#039;s Basilica','母','（母父）')+'<td class="info">')
  +entry(3,3)),'202609281901');
 assert.deepEqual(r.horses[0].jockeyRecord,{starts:7,wins:3,seconds:2,thirds:1});
 assert.deepEqual([r.horses[0].sire,r.horses[0].dam,r.horses[0].damSire],['フリオーソ','フクシマブリリオ','モンテロッソ']);
 assert.deepEqual(r.horses[1].jockeyRecord,{starts:0,wins:0,seconds:0,thirds:0});
 assert.equal(r.horses[1].sire,"St Mark's Basilica");
 // Apprentice marks (☆) used to hide the weight carried.
 assert.equal(r.horses[0].weightCarried,54);assert.equal(r.horses[1].weightCarried,54);
 // Past timing cells such as "1:12.3　2-3-4　38.5" are never read as a ride record.
 assert.equal(r.horses[2].jockeyRecord,undefined);assert.equal(r.horses[2].sire,undefined);
 assert.deepEqual(narJockeyFactors(r.horses[0]),[{label:'騎手相性',samples:7,impact:0,wins:3,top3:6,winRate:42.9,top3Rate:85.7,record:'3-2-1-1'}]);
 assert.equal(narJockeyFactors(r.horses[1])[0].samples,0);assert.deepEqual(narJockeyFactors(r.horses[2]),[]);
 const ranked=narRank({profile,model},[{...horse(1),jockeyRecord:{starts:7,wins:3,seconds:2,thirds:1}},horse(2)],context);
 assert.equal(ranked.find(h=>h.number===1).historyFactors.find(f=>f.label==='騎手相性').record,'3-2-1-1');
 assert.equal(ranked.find(h=>h.number===2).historyFactors.some(f=>f.label==='騎手相性'),false);
});
test('sire progeny rows compare today\'s distance band with all progeny and wait for collected sires',()=>{
 // Profile rates are smoothed as (count+1.5)/(n+20) and (top3+4.5)/(n+20).
 const sires={...profile,sire:{"StMark'sBasilica":{n:100,w:16.5/120,t:34.5/120,f:5}},sireDistance:{"StMark'sBasilica|6":{n:40,w:9.5/60,t:20.5/60,f:4.2}}};
 const [f]=narPedigreeFactors(sires,{sire:"St Mark's Basilica"},1200);
 assert.deepEqual(f,{label:'血統適性',samples:40,impact:0,wins:8,top3:16,winRate:20,top3Rate:40,averageFinish:4.2,baseline:30,subject:"St Mark's Basilica産駒・1200〜1399m"});
 assert.deepEqual(narPedigreeFactors(sires,{sire:"St Mark's Basilica"},1600),[]);
 assert.deepEqual(narPedigreeFactors(profile,{sire:'未集計'},1200),[]);assert.deepEqual(narPedigreeFactors(sires,{},1200),[]);
 const ranked=narRank({profile:sires,model},[{...horse(1),sire:"St Mark's Basilica"},horse(2)],context);
 assert.equal(ranked.find(h=>h.number===1).historyFactors.find(f=>f.label==='血統適性').baseline,30);
});
test('地方の結果から通過順と騎手を拾う（中央の近走に足す用）。形の違う通過順は捨てる',()=>{
 const row=(n,finish,corner,jockey)=>`<tr class="tBorder"><td class="a">${finish}</td><td class="c">${n}</td><td class="horseName">馬${n}</td><td class="jockeyName"><a href="#">${jockey}（JRA）</a></td><td class="n">${corner}</td><td class="o">1</td><td class="p">1.2</td></tr>`;
 const r=parseNarResult(`<section class="gradeTable">${row(1,1,'３-３-３-３','戸崎圭太')+row(2,2,'','川田将雅')+row(3,3,'中止','騎手')}</section>`);
 assert.equal(r.finishers[0].corners,'3-3-3-3');assert.equal(r.finishers[0].jockey,'戸崎圭太');
 assert.equal(r.finishers[1].corners,undefined);assert.equal(r.finishers[2].corners,undefined);
});
test('result popularity uses exact class o, not gate; cancelled runners separate',()=>{
 const row=(n,finish)=>`<tr class="tBorder"><td class="a">${finish}</td><td class="b courseNum">8</td><td class="c">${n}</td><td class="horseName">馬${n}</td><td class="o popularNum">2</td><td class="p">3.4</td></tr>`;
 const r=parseNarResult(`<section class="gradeTable">${row(1,1)+row(2,'取消')}</section><div class="twoRefundTable"><tr><td class="title">単勝</td><td class="a">1</td><td class="refundMoney">340円</td><td class="c">2人気</td></tr></div>`);
 assert.equal(r.isFinished,true);assert.equal(r.finishers[0].popularity,2);assert.deepEqual(r.scratched,[2]);assert.equal(r.payouts[0].payout,340);assert.equal(parseNarResult('').isFinished,false);
 assert.throws(()=>parseNarResult(`<h4>2025年9月28日 船橋 第1競走</h4><section class="gradeTable">${row(1,1)}</section>`,'202609281901'));
});
const profile={meta:{dateTo:'2026-08-31'},horse:{'1':{n:2,w:2.5/22,t:6.5/22,f:2}},horseSurface:{},horseDistance:{},horseCourse:{},jockey:{},trainer:{},gate:{},horseRecent5:{}};
const context={date:'2026-09-28',racecourse:'船橋',surface:'ダート',distanceM:1200};
const horse=(number)=>({horseId:String(number),jockeyId:'2',trainerId:'3',gate:1,number,name:`馬${number}`,odds:null,popularity:0});
const model={roles:Object.fromEntries([1,2,3].map(t=>[String(t),{mode:'relative',intercept:0,coef:Array.from({length:28},(_,i)=>i===1?1:0)}]))};
test('NAR feature defaults and population-independent relative ranking are finite',()=>{
 const input=narHistoryInputs(profile,horse(1),context);assert.equal(input.values.length,28);assert.equal(input.values[1],2.5/22);assert.equal(input.values[3],2/18);assert.equal(input.values[7],.5);
 const scored=narRank({profile,model},[horse(1),horse(2)],context);
 assert.equal(scored[0].number,1);assert.equal(scored[0].firstSuitability,100);assert.ok(Math.abs(scored.reduce((s,h)=>s+h.firstProbability,0)-1)<1e-12);
 assert.equal(scored[0].probabilityKind,'ranking-share');assert.ok(scored[0].parameterFactors[0].impact>0);
 assert.throws(()=>narRank({profile,model},[horse(1)],{...context,date:'2026-08-31'}));
 assert.deepEqual(narRank({profile,model},[horse(2),horse(3)],context).map(h=>h.firstSuitability),[50,50]);
});
test('NAR form ranks are independent of current popularity and odds',()=>{
 const first=narRank({profile,model},[horse(1),horse(2)],context);
 const second=narRank({profile,model},[{...horse(1),popularity:12,odds:999},{...horse(2),popularity:1,odds:1.1}],context);
 assert.deepEqual(first.map(h=>h.firstProbability),second.map(h=>h.firstProbability));
});
test('released hybrid coefficients must be finite and match each feature vector',()=>{
 const valid={version:'nar-history-ranker-v1',features:Array(28).fill('test'),roles:Object.fromEntries([1,2,3].map(t=>[String(t),{mode:'hybrid',intercept:0,coef:Array(56).fill(0)}]))};
 assert.doesNotThrow(()=>validateNarModel(valid));
 for(const mutate of [m=>m.roles['2'].coef.pop(),m=>m.roles['1'].coef[0]=NaN,m=>m.roles['3'].intercept=Infinity,m=>m.roles['1'].mode='unknown',m=>m.version='unknown',m=>m.features.pop()]){
  const bad=structuredClone(valid);mutate(bad);assert.throws(()=>validateNarModel(bad));
 }
 const ranked=narRank({profile,model:{...valid,release:{validatedRanking:true}}},[horse(1),horse(2)],context);
 assert.equal(ranked[0].verdict,'地方専用ハイブリッド評価');
 assert.equal(ranked[0].probabilityKind,'ranking-share');
});
test('model rollout refreshes future NAR forecasts only, preserving JRA and past audits',()=>{
 const now=Date.parse('2026-09-29T00:00:00Z'),activation='2026-09-28T22:00:00Z';
 const old={generatedAt:'2026-09-28T21:00:00Z',startsAt:now+3600000,final:false,preview:false};
 const entries=[['live:202609291901',old],['preview:202609301901',{...old,preview:true}],['live:2606040911',old],['live:202609291902',{...old,startsAt:now}],['live:202609281901',{...old,final:true}],['live:202609291903',{...old,generatedAt:activation}],['live:202609291904',{...old,startsAt:null}]];
 const metas=new Map(entries);expireNarReleaseMetas(metas,activation,now);
 assert.deepEqual([...metas.keys()],entries.slice(2).map(([k])=>k));
 const invalid=new Map(entries);expireNarReleaseMetas(invalid,'invalid',now);assert.equal(invalid.size,entries.length);
});
const rate={samples:1000,hits:500,rate:.5};
const signal={status:'adopted',gap:2,audit:{...rate,baseline:.3,difference:.2,differenceCI:[.1,.3],win:rate,tenPlus:rate}};
const validation={version:'nar-conditions-v1',periods:{audit:'2026'},ranking:{},tendencies:[],signals:{danger:signal,longshot:signal,confidence:{status:'adopted',thresholds:[.1,.2,.3],minimumFieldSize:6,bins:[0,1,2,3].map(bin=>({bin,audit:{winner:rate,twoPlaced:rate}}))}}};
const field=Array.from({length:10},(_,i)=>({number:i+1,popularity:10-i,firstProbability:(10-i)/55}));
test('NAR references apply only adopted rules, require complete market, and never invent market probability',()=>{
 const result=narReferenceSignals(field,validation,context);
 assert.equal(result.picks.longshotCandidates.length,2);
 assert.equal(result.picks.longshotCandidates[0].firstRank,3);
 assert.ok(result.picks.longshotCandidates.every(h=>h.number!==result.picks.main.number && h.number!==result.picks.rival.number));
 assert.equal(result.picks.longshotCandidates[0].marketGap,undefined);
 assert.ok(result.reference.danger.numbers.includes(10));
 assert.ok(result.confidence);assert.match(result.confidence.detail,/1,000/);
 const missing=narReferenceSignals(field.map((h,i)=>i? h:{...h,popularity:0}),validation,context);
 assert.equal(missing.picks.longshotStatus,'unavailable');assert.equal(missing.reference.danger.status,'market-missing');
 const duplicate=narReferenceSignals(field.map((h,i)=>i? h:{...h,popularity:1}),validation,context);
 assert.equal(duplicate.reference.danger.status,'adopted');
 assert.equal(duplicate.picks.status,'ready');
 const rejected=narReferenceSignals(field,{...validation,signals:{...validation.signals,longshot:{...signal,status:'rejected'}}},context);
 assert.equal(rejected.picks.longshotCandidates.length,0);
 assert.equal(narReferenceSignals(field.slice(0,5),validation,context).confidence,null);
 assert.equal(narReferenceSignals(field,undefined,context).reference,null);
});
test('NAR 妙味馬 = 1着適性3〜8位・4番人気以下・人気順位より上, held without a complete market',()=>{
 const result=narReferenceSignals(field,validation,context);
 assert.deepEqual(result.picks.valueHorses.map(h=>[h.number,h.firstRank]),[[3,3],[4,4],[5,5]]);
 assert.match(result.picks.valueBasis,/地方/);
 assert.deepEqual(narReferenceSignals(field,undefined,context).picks.valueHorses.map(h=>h.number),[3,4,5]);
 assert.equal(narReferenceSignals(field.map((h,i)=>i? h:{...h,popularity:0}),validation,context).picks.valueHorses,undefined);
});
test('NAR condition routing matches Python boundaries and safe local fallback',()=>{
 assert.equal(narConditionKey({...context,distanceM:1400},'courseDistance'),'船橋|ダート|mile');
 assert.equal(narConditionKey({...context,distanceM:1801},'courseDistance'),'船橋|ダート|long');
 assert.equal(narConditionKey(context,'courseGoing'),'船橋|ダート|不明');
 const global={version:'nar-history-ranker-v1',features:Array(28).fill('test'),roles:Object.fromEntries([1,2,3].map(t=>[String(t),{mode:'hybrid',intercept:0,coef:Array.from({length:56},(_,i)=>i===1?1:0)}]))};
 const conditional={...global,conditionalRoles:{'1':{kind:'course',models:{'船橋|ダート':{intercept:0,coef:Array.from({length:56},(_,i)=>i===1?-1:0)}}}}};
 assert.doesNotThrow(()=>validateNarModel(conditional));
 const out=narRank({profile,model:conditional},[horse(1),horse(2)],context);
 assert.ok(out.find(h=>h.number===2).firstProbability>out.find(h=>h.number===1).firstProbability);
 const fallback=narRank({profile,model:conditional},[horse(1),horse(2)],{...context,racecourse:'高知'});
 assert.ok(fallback.find(h=>h.number===1).firstProbability>fallback.find(h=>h.number===2).firstProbability);
 conditional.conditionalRoles['1'].models['船橋|ダート'].coef.pop();assert.throws(()=>validateNarModel(conditional));
});
