import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const load=async(file,replace=s=>s)=>{const code=ts.transpileModule(replace(readFileSync(new URL(file,import.meta.url),'utf8')),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;return `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;};
const corner=await load('../lib/corner-reference.ts',s=>s.replace(/import model from[^\n]+\n/,'const model:any={leagues:{jra:{},nar:{}},audit:{jra:{4:{mae:3}}},courses:{}};\n'));
const {pacePercents,paceInputs,PACE_PERCENT_BASE}=await import(await load('../lib/pace-percent.ts',s=>s.replace('"./corner-reference"',JSON.stringify(corner))));
// scripts/rein_pace_research.py の simple_row と同じ入力（10頭、ダート1800m、稍重）。Python 側の答え：差し 7.87%、前残り 72.79%。
const histories=[[[1,1,1,1],[2,2,1,1],[1,1,2,3]],[[5,5,4,3],[8,8,6,5]],[[12,12,11,9],[10,11,11,10],[14,13,12,8],[9,9,9,9],[13,13,10,7]],[],[[3,3,4,5]],[[7,6,6,4],[6,6,5,5]],[[11,11,12,12]],[[2,2,2,2],[1,1,1,2]],[],[[9,10,8,6],[12,12,12,10]]];
const horses=histories.map((runs,i)=>({number:i+1,name:`馬${i+1}`,style:'',recentPositions:runs.map(r=>r.map(v=>String(v).padStart(2,'0')).join('-'))}));
test('研究スクリプトと同じ入力・同じ％になる',()=>{
 const x=paceInputs(horses,'ダート・右 1800m','稍重');
 const expected={eMin:0.13333333333333333,eSecond:0.15555555555555556,eMean:0.6097222222222223,eStd:0.35155902776063086,frontShare:0.2,backShare:0.5,leadShare:0.2,advanceMean:0.49166666666666664,field18:0.5555555555555556,dirt:1,distance2000:0.9,wet:1,knownShare:0.8};
 for(const [k,v] of Object.entries(expected))assert.ok(Math.abs(x[k]-v)<1e-9,`${k} ${x[k]} != ${v}`);
 assert.deepEqual(pacePercents(horses,'ダート・右 1800m','稍重','jra'),{closers:8,front:73,known:8,field:10});
});
test('中央の平地・8〜18頭・通過順が半数以上あるときだけ出す',()=>{
 assert.equal(pacePercents(horses,'ダート・右 1800m','稍重','nar'),null);
 assert.equal(pacePercents(horses,'障害・芝 3000m','良','jra'),null);
 assert.equal(pacePercents(horses.slice(0,7),'芝・左 1600m','良','jra'),null);
 assert.equal(pacePercents(horses.map((h,i)=>i<6?{...h,recentPositions:[]}:h),'芝・左 1600m','良','jra'),null);
});
test('検証した範囲の外には出さない',()=>{
 for(let seed=0;seed<200;seed++){
  const n=8+seed%11,field=Array.from({length:n},(_,i)=>({number:i+1,name:'',style:'',recentPositions:Array.from({length:1+(seed+i)%5},(_,k)=>{const a=1+(seed*7+i*3+k*5)%n,b=1+(seed*3+i*5+k)%n;return `${a}-${b}`;})}));
  const p=pacePercents(field,seed%2?'芝・右 2000m':'ダート・左 1200m',seed%3?'良':'不良','jra');
  assert.ok(p&&p.closers>=4&&p.closers<=25&&p.front>=45&&p.front<=85);
 }
 assert.deepEqual(PACE_PERCENT_BASE,{closers:11,front:67});
});
