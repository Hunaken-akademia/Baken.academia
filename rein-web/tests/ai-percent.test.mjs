import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync(new URL('../lib/ai-percent.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {marketPercents,leadPercents,racePercents,percentText}=await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const field=(odds)=>odds.map((o,i)=>({number:i+1,name:`馬${i+1}`,odds:o,earlyPosition:i+1}));
test('1着％は全頭で100％になり、3着内％は1着％以上で人気順に並ぶ',()=>{
 for(const league of ['jra','nar'])for(const odds of [[1.5,4,8,15,30,60],[2.2,3.9,6.5,9,14,22,35,48,70,120],[3.1,4.5,6,8,11,15,19,24,33,45,60,80,110,150,200,300]]){
  const rows=marketPercents(field(odds),league);
  assert.ok(Math.abs(rows.reduce((s,r)=>s+r.win,0)-1)<1e-9);
  rows.forEach((r,i)=>{assert.ok(r.top3>=r.win&&r.top3<=0.99);if(i)assert.ok(r.top3<=rows[i-1].top3);});
  const total=rows.reduce((s,r)=>s+r.top3,0);assert.ok(total>2.4&&total<3.6,`${league} ${odds.length}頭 合計${total}`);
 }
});
test('オッズが欠けた馬がいる・5頭未満なら出さない',()=>{
 assert.equal(marketPercents(field([2,3,null,5,8,10]),'nar'),null);assert.equal(marketPercents(field([2,3,4,5]),'nar'),null);assert.equal(racePercents(field([2,3,null,5,8,10]),'jra'),null);
});
test('ハナ％は序盤位置の前から順に当て、記録のない馬は含めない',()=>{
 const rows=leadPercents([{number:1,earlyPosition:6},{number:2,earlyPosition:1.5},{number:3,earlyPosition:null},{number:4,earlyPosition:1.5},{number:5,earlyPosition:9},{number:6,earlyPosition:10}],'nar');
 assert.deepEqual(rows.map(r=>r.number),[2,4,1,5,6]);assert.deepEqual(rows.map(r=>r.lead),[46,27,19,6,6]);
});
test('万馬券％は中央の9頭以上だけ、1番人気が強いほど下がる',()=>{
 const big=field([3.1,4.5,6,8,11,15,19,24,33,45,60,80,110,150]),solid=field([1.4,6,9,12,18,25,30,40,55,70,90,120,150,200]);
 assert.ok(racePercents(big,'jra').bigTrio>racePercents(solid,'jra').bigTrio);assert.equal(racePercents(big,'nar').bigTrio,null);assert.equal(racePercents(field([1.5,4,8,15,30,60]),'jra').bigTrio,null);
 assert.equal(racePercents(solid,'jra').favorite.number,1);assert.equal(percentText(0.004),'1%未満');assert.equal(percentText(0.356),'36%');
});
