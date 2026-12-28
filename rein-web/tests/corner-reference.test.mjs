import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const model = JSON.parse(readFileSync(new URL('../lib/corner-reference-model.json', import.meta.url), 'utf8'));
const source = readFileSync(new URL('../lib/corner-reference.ts', import.meta.url), 'utf8').replace('import model from "./corner-reference-model.json";', `const model = ${JSON.stringify(model)};`);
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { parseSequence, extractMapPositions, stagePosition, cornerFeatures, predictCorner, courseStages, mapSlot, pastRunContext, marketReady } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('passing parser reads the dedicated cells and rejects unrelated dates, invalid ranks and malformed sequences', () => {
  assert.deepEqual(extractMapPositions('<div>09-12</div><p class="hr-denma__passing">2-3-4-5</p><p class="hr-denma__passing">--</p><p class="hr-denma__passing">1-19</p>'), ['2-3-4-5']);
  for (const value of ['', '2026-09-12', '0-2', '2-19', '1-2-3-4-5', 'NaN-2']) assert.deepEqual(parseSequence(value), []);
});
test('two-corner sequences never become 1st or 2nd corner history', () => {
  assert.equal(stagePosition([8,4],1), null);
  assert.equal(stagePosition([8,4],2), null);
  assert.equal(stagePosition([8,4],3), 8);
  assert.equal(stagePosition([8,4],4), 4);
  assert.equal(stagePosition([7,6,5],2), 7);
  assert.equal(stagePosition([7,6,5],0), 7);
});
test('runtime features and prediction match the Python training golden example', () => {
  const history=[[2,3,4,5],[1,2,2,3],[4,5],[3,4,3]];
  const base=[.3125,.25892857142857145,.0625,.8,.15625,.25,.75,.8888888888888888];
  const ext=[...base,.28380102040816324,.2];
  cornerFeatures(history,4,16,6).forEach((value,i) => assert.ok(Math.abs(value-base[i])<1e-12));
  cornerFeatures(history,4,16,6,{fields:[14,16,undefined,12],lastDistance:1600,distance:1800}).forEach((value,i) => assert.ok(Math.abs(value-ext[i])<1e-12));
  const passing=history.map((r)=>r.join('-'));
  const facts=[{passing:passing[0],field:14,distance:1600},{passing:passing[1],field:16},{passing:passing[2]},{passing:passing[3],field:12}];
  const horse={number:1,name:'test',gate:6,style:'先行',mapPositions:passing,pastRuns:facts,popularity:3};
  // Values from scripts/train_corner_reference.py features()+extended_features() with the shipped JSON.
  assert.ok(Math.abs(predictCorner(horse,4,16,'芝右1800m').position-5.6549833758946155)<1e-9);
  assert.ok(Math.abs(predictCorner(horse,4,16,'芝右1800m',{market:true}).position-4.663240500470324)<1e-9);
  assert.ok(Math.abs(predictCorner(horse,4,16,'ダート右1800m',{league:'nar'}).position-7.272374538095239)<1e-9);
  assert.ok(Math.abs(predictCorner(horse,4,16,'ダート右1800m',{league:'nar',market:true}).position-5.026290188537617)<1e-9);
  assert.equal(predictCorner({...horse,mapPositions:[]},4,16,'芝右1800m'),null);
  assert.equal(predictCorner(horse,4,16,'障害3000m'),null);
  assert.equal(predictCorner(horse,2,16,'ダート右1800m',{league:'nar'}),null);
});
test('past-run cells that do not line up with the passing list are ignored', () => {
  const horse={number:1,name:'x',gate:3,style:'',mapPositions:['3-3-2-1','5-5'],pastRuns:[{passing:'5-5',field:10,distance:1400}]};
  assert.deepEqual(pastRunContext(horse),{fields:[],lastDistance:undefined});
  assert.equal(marketReady([{popularity:1},{popularity:2}]),true);
  assert.equal(marketReady([{popularity:1},{popularity:null}]),false);
});
test('actual course stage metadata hides nonexistent corners and unknown courses', () => {
  assert.deepEqual(courseStages('中山 11R','芝右外1200m'),[3,4]);
  assert.deepEqual(courseStages('東京 11R','芝左1800m'),[2,3,4]);
  assert.deepEqual(courseStages('中山 11R','ダート右1800m'),[1,2,3,4]);
  assert.equal(courseStages('園田 11R','ダート右1400m'),null);
  assert.deepEqual(courseStages('新潟 11R','芝1000m'),[]);
});
test('all horse dots fit within the diagram with distinct positions for up to 18 runners', () => {
  for (let n=1;n<=18;n++) for (const curved of [false,true]) {
    const points=Array.from({length:n},(_,i)=>mapSlot(i,n,curved));
    assert.equal(new Set(points.map((p)=>`${p.x},${p.y}`)).size,n);
    for (const p of points) assert.ok(p.x>=18 && p.x<=382 && p.y>=18 && p.y<=312);
  }
});
