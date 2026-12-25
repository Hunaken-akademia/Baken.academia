import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const load=p=>import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(readFileSync(new URL(p,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64'));
const {markFor,roleFor,ticketAxis,betTypeKey,raceResultSummary}=await load('../lib/race-result-summary.ts');
const {referenceResults}=await load('../lib/reference-results.ts');
const {ticketTypeKey}=await load('../lib/performance.ts');

const picks={status:'ready',main:{number:7},rival:{number:11},longshot:null,valueHorses:[{number:6}]};
test('NAR horses without saved marks get marks from the picks; others stay blank',()=>{
  assert.equal(markFor({number:7,mark:''},picks),'◎');
  assert.equal(markFor({number:11,mark:''},picks),'○');
  assert.equal(markFor({number:2,mark:''},picks),'');
  assert.equal(markFor({number:2,mark:'・'},picks),'');
  assert.equal(markFor({number:2,mark:'☆'},picks),'☆'); // JRA keeps its own marks
  assert.equal(roleFor(6,picks),'妙味馬');
  assert.equal(markFor({number:7,mark:''},{...picks,status:'unavailable'}),'');
});
test('ticket axis is the win-bet main line',()=>{
  assert.equal(ticketAxis([{type:'単勝',tiers:[{group:'本線',selections:['2']}]}]),2);
  assert.equal(ticketAxis([]),null);
});
test('NAR payout names are normalized so 枠連 and trio bets can be matched',()=>{
  assert.equal(betTypeKey('枠連複'),'枠連');assert.equal(betTypeKey('三連複'),'3連複');assert.equal(betTypeKey('馬連複'),'馬連');
  assert.equal(betTypeKey('枠連単'),'枠連単');
  assert.equal(ticketTypeKey('枠連複'),'枠連');
  const [line]=referenceResults([{type:'枠連',tiers:[{group:'本線',selections:['6-6']}]}],true,[{type:'枠連複',selection:'6-6',payout:1360}]);
  assert.equal(line.status,'hit');assert.equal(line.returnYen,1360);
});
test('result summary: top3 with saved popularity fallback, main finish and main-line hits',()=>{
  const horses=[{number:7,name:'A',mark:'',popularity:3},{number:6,name:'B',mark:'',popularity:4},{number:10,name:'C',mark:'',popularity:5},{number:2,name:'D',mark:'',popularity:1}];
  const tickets=[{type:'単勝',tiers:[{group:'本線',selections:['2']}]},{type:'三連複',tiers:[{group:'本線',selections:['6-7-10']}]},{type:'枠連',tiers:[{group:'本線',selections:['2-8']}]}];
  const payouts=[{type:'単勝',selection:'7',payout:350},{type:'三連複',selection:'6-7-10',payout:5230},{type:'枠連複',selection:'6-6',payout:1360}];
  const s=raceResultSummary({finished:true,finishers:[{number:6,finish:2,popularity:0},{number:7,finish:1,popularity:0},{number:10,finish:3}],horses,picks,tickets,payouts,prestart:true});
  assert.deepEqual(s.top3.map(f=>[f.finish,f.number,f.popularity,f.mark]),[[1,7,3,'◎'],[2,6,4,''],[3,10,5,'']]);
  assert.equal(s.main.finish,1);
  assert.deepEqual(s.lines.map(l=>[l.type,l.status]),[['単勝','miss'],['3連複','hit'],['枠連','miss']]);
  assert.equal(s.hitCount,1);
  assert.equal(raceResultSummary({finished:true,finishers:[{number:7,finish:1}],horses,picks,tickets,payouts,prestart:false}).lines,null);
  assert.equal(raceResultSummary({finished:false,finishers:[],horses,picks,tickets,payouts,prestart:true}),null);
});
test('finish order with popularity 0 falls back to the saved popularity',async()=>{
  const {popularityPattern}=await load('../lib/race-day-trends.ts');
  const r=popularityPattern([{number:7,finish:1,popularity:0},{number:6,finish:2,popularity:0},{number:10,finish:3,popularity:0}],[{number:7,popularity:3},{number:6,popularity:4},{number:10,popularity:5}]);
  assert.equal(r.pattern,'A-B-B');assert.equal(r.source,'保存時点の人気');
});
