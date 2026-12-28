import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const compile=n=>ts.transpileModule(readFileSync(new URL(`../lib/${n}.ts`,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const uri=c=>`data:text/javascript;base64,${Buffer.from(c).toString('base64')}`;
const corner=compile('corner-reference').replace('"./corner-reference-model.json"',JSON.stringify(uri(`export default ${readFileSync(new URL('../lib/corner-reference-model.json',import.meta.url),'utf8')}`)));
const {scenarioView,escapeCandidates,scenarioRanking,scenarioLeaders,scenarioComparison}=await import(uri(compile('pace-scenarios').replace('"./corner-reference"',JSON.stringify(uri(corner))).replace('"./marks"',JSON.stringify(uri(compile('marks'))))));
const horses=[{number:1,name:'逃げ',style:'逃げ',popularity:1,mapPositions:['1-1-1-2']},{number:2,name:'先行',style:'先行',popularity:2,mapPositions:['2-2-2-3']},{number:3,name:'差し',style:'差し',popularity:8,mapPositions:['7-6-4-2']},{number:4,name:'不明',style:'不明',popularity:4,mapPositions:[]}];
test('pace assumptions set fit from past multipliers, independently from popularity',()=>{
 const before=JSON.stringify(horses),slow=scenarioView(horses,'lone',[1]),fast=scenarioView(horses,'duel',[1,2]);
 assert.equal(slow.rows[0].fit,'追い風');assert.equal(slow.rows[2].fit,'注意');assert.equal(fast.rows[0].fit,'追い風');assert.equal(fast.rows[2].fit,'追い風');assert.equal(JSON.stringify(horses),before);
 assert.ok(slow.rows[0].reason.includes('約2倍'));
 assert.deepEqual(fast.rows.map(r=>r.fit),scenarioView(horses.map(h=>({...h,popularity:99})), 'duel',[1,2]).rows.map(r=>r.fit));
});
test('selected leader affects early order; missing history is explicit and ordinal slots bounded',()=>{
 const v=scenarioView(horses,'lone',[3]);assert.equal(v.rows[2].positions[0],1);assert.equal(v.rows[2].positions[4],1);assert.equal(v.rows[3].positions[0],null);assert.equal(v.rows[3].fit,'未判定');
 for(const stage of [0,1,2,3,4]){const positions=v.rows.map(r=>r.positions[stage]).filter(p=>p!==null);assert.equal(new Set(positions).size,positions.length);assert.ok(positions.every(p=>Number.isInteger(p)&&p>=1&&p<=horses.length));}
 assert.ok(v.warnings.some(w=>w.includes('逃げ以外')));
});
test('progress evidence and invalid assumptions are held visibly',()=>{
 const v=scenarioView(horses,'sustain',[]);assert.equal(v.rows[2].fit,'追い風');assert.equal(v.rows[3].fit,'未判定');assert.ok(scenarioView(horses,'duel',[999]).warnings.length);assert.ok(scenarioView(horses,'lone',[1,2]).warnings.length);assert.deepEqual(escapeCandidates(horses).map(h=>h.number),[1,2]);
});
test('scenario ranking = base finish order times the multiplier, without changing inputs',()=>{
 const h=horses.map((h,i)=>({...h,firstProbability:.3-i*.04})),before=JSON.stringify(h);
 assert.deepEqual(scenarioRanking(h,'baseline',[1],true).map(r=>r.horse.number),[1,2,3,4]);
 // 差しが届く: the 差し horse (0.22 × 1.16) passes the 先行 horse (0.26 × 0.87).
 assert.deepEqual(scenarioRanking(h,'closers',[],true).map(r=>r.horse.number),[1,3,2,4]);
 const lone=scenarioRanking(h,'lone',[3],true);assert.equal(lone[0].horse.number,3);assert.equal(lone[0].shift,2);
 for(const r of lone)assert.ok(Math.abs(r.referenceScore-(Math.log(r.horse.firstProbability)+Math.log(r.factor)))<1e-12);
 assert.equal(JSON.stringify(h),before);assert.deepEqual(scenarioRanking(h,'lone',[1],false),[]);
 assert.deepEqual(scenarioRanking(h.map((v,i)=>({...v,firstProbability:i===0?undefined:v.firstProbability})),'lone',[1],true),[]);
});
test('with odds the base order follows the market blend (same as the 展開ビュー goal)',()=>{
 const h=horses.map((h,i)=>({...h,firstProbability:.3-i*.04,odds:[9.5,2.1,3.0,30][i]}));
 assert.deepEqual(scenarioRanking(h,'baseline',[],true).map(r=>r.horse.number),[2,3,1,4]);
});
test('six-column comparison uses reproducible per-scenario leaders and actual post-sort rank deltas',()=>{
 const h=horses.map((h,i)=>({...h,firstProbability:.3-i*.04})),before=JSON.stringify(h),columns=scenarioComparison(h,[2,1],true);
 assert.equal(columns.length,6);assert.deepEqual(columns[1].leaders,[2]);assert.deepEqual(columns[3].leaders,[2,1]);
 for(const col of columns){assert.deepEqual(col.ranking,scenarioRanking(h,col.scenario.id,scenarioLeaders(h,col.scenario.id,[2,1]),true));assert.deepEqual(col.ranking.map(r=>r.rank),[1,2,3,4]);assert.ok(col.ranking.every(r=>r.shift===r.baseRank-r.rank));}
 assert.equal(JSON.stringify(h),before);
 assert.deepEqual(scenarioRanking(h,'lone',[1,2],true),[]);assert.deepEqual(scenarioRanking(h,'duel',[1],true),[]);
 assert.deepEqual(scenarioRanking(h.map((v,i)=>i?v:{...v,firstProbability:NaN}),'baseline',[],true),[]);
 assert.deepEqual(scenarioRanking(h.map((v,i)=>i?v:{...v,firstProbability:1.01}),'baseline',[],true),[]);
});
test('激化（ハイ）は中団より後ろが追い風、ゆったりは先行が追い風。理由に倍率を添える',()=>{
 const field=[{number:1,name:'a',style:'逃げ',popularity:1},{number:2,name:'b',style:'好位',popularity:2},{number:3,name:'c',style:'先行',popularity:3},{number:4,name:'d',style:'差し',popularity:4}];
 const fast=scenarioView(field,'duel',[1]),slow=scenarioView(field,'lone',[1]);
 assert.deepEqual(fast.rows.map(r=>r.fit),['追い風','中立','注意','追い風']);assert.ok(fast.rows[2].reason.includes('約0.81倍'));
 assert.deepEqual(slow.rows.map(r=>r.fit),['追い風','注意','追い風','注意']);assert.ok(slow.rows[2].reason.includes('序盤がゆったり'));
});
