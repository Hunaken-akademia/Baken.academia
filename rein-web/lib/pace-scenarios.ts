import { horseSequences, marketReady, predictCorner, type MapHorse } from "./corner-reference";
import {replayFinishScores,roleOrder} from "./marks";
export const PACE_SCENARIOS = [
 {id:"baseline",label:"基本想定",flow:"近走の位置取り",premise:"近走の通過順から序盤の並びを確認。",watch:"逃げ候補の頭数と各馬の普段の位置。"},
 {id:"lone",label:"単騎逃げ・ゆったり",flow:"スロー寄り",premise:"選んだ馬がハナを取り、他の馬が競りかけずに落ち着く。",watch:"競りかけと後続の早めの進出。差し馬は位置取りも確認。"},
 {id:"steady",label:"逃げ争い控えめ",flow:"平均寄り",premise:"選んだ馬が前へ行くが、序盤の争いは長引かない。",watch:"前に付ける頭数と好位から動ける馬。"},
 {id:"duel",label:"逃げ争い激化",flow:"ハイ寄り",premise:"複数の馬がハナを譲らず、序盤からペースが上がる。",watch:"競り合いが続くか。前が消耗すれば差し勢に出番。"},
 {id:"sustain",label:"早めに動く展開",flow:"途中から加速",premise:"序盤は落ち着くが、中盤から動き、長く脚を使う。",watch:"近走で途中から位置を上げた馬。通過順だけでは持久力は判断できない。"},
 {id:"closers",label:"差しが届く展開",flow:"前が苦しくなる",premise:"前が消耗し、後方で脚をためた馬が届く条件を置く。",watch:"差し・追込馬の位置と着順適性。上がり時計や進路も別途確認。"},
] as const;
export type PaceScenarioId=typeof PACE_SCENARIOS[number]['id'];
export type ScenarioHorse=MapHorse & {popularity:number;firstProbability?:number;secondProbability?:number;thirdProbability?:number;odds?:number|null;reinMarketFirstProbability?:number|null};
const styles=["逃げ","先行","好位","差し","追込"] as const;
type Style=typeof styles[number];

// 中央の過去レース（JRA成績のハロンラップ、2023〜2025年。2023・2024年は取り直せた一部の開催日）を、各条件が実際に起きたレースだけに絞り、
// 「実際の1着数 ÷ 人気（頭数別）から見込まれる1着数」を脚質ごとに出し、全レースでの同じ比で割った倍率。
// 1より大きいほど、その展開になったとき普段より勝っている。条件の決め方（コース×馬場ごと）：
//  単騎・ゆったり = 最初の3ハロンが遅い方から4分の1 / 控えめ = 真ん中の半分 / 激化 = 速い方から4分の1 /
//  差しが届く = 速い方から10分の1 / 早めに動く = 中盤（最初と最後の3ハロンの間）のラップが速い方から4分の1。
// leader は「選んだ馬が実際に先頭（激化は1・2番手）で回った」ときの倍率（その馬の人気の見込みに対して）。
// advance / steadyRunner は近走で最初から最後の通過点へ位置を上げた馬 / 上げなかった馬。
// 出どころ: scripts/rein_replay_scenario_research.py, docs/validation/replay-accuracy-20261228.md
export const SCENARIO_FACTORS: Record<Exclude<PaceScenarioId,"baseline">,{styles:Record<Style,number>;leader?:number;advance?:number;steadyRunner?:number;races:number}> = {
 lone:{styles:{逃げ:1.04,先行:1.23,好位:0.91,差し:0.92,追込:0.93},leader:2.02,races:863},
 steady:{styles:{逃げ:1.00,先行:1.01,好位:1.02,差し:0.95,追込:0.85},leader:1.81,races:1349},
 duel:{styles:{逃げ:0.98,先行:0.81,好位:1.04,差し:1.14,追込:1.28},leader:1.31,races:881},
 sustain:{styles:{逃げ:1.09,先行:0.92,好位:1.07,差し:1.08,追込:0.82},advance:1.08,steadyRunner:0.98,races:688},
 closers:{styles:{逃げ:0.94,先行:0.87,好位:0.99,差し:1.16,追込:1.33},leader:1.27,races:386},
};
const SCENARIO_WORD:Record<Exclude<PaceScenarioId,"baseline">,string>={lone:"序盤がゆったり流れた",steady:"序盤が平均的に流れた",duel:"序盤が速く流れた",sustain:"中盤が速く流れた",closers:"序盤がとても速く流れた"};
const UP=1.08,DOWN=0.92;
const fitOf=(factor:number):"追い風"|"注意"|"中立"=>factor>=UP?"追い風":factor<=DOWN?"注意":"中立";
const times=(factor:number)=>`約${Number(factor.toFixed(factor>=1.95?1:2))}倍`;

export function positionEvidence(horse:MapHorse){const sequences=horseSequences(horse);return {sequences,samples:sequences.length,early:sequences.length?sequences.reduce((s,v,i)=>s+v[0]*(5-i),0)/sequences.reduce((s,_,i)=>s+5-i,0):null,leads:sequences.filter(v=>v[0]===1).length,advances:sequences.filter(v=>v.at(-1)!<v[0]).length};}
export function escapeCandidates(horses:ScenarioHorse[]){return horses.filter(h=>h.style==="逃げ"||(positionEvidence(h).early??Infinity)<=3).sort((a,b)=>(positionEvidence(a).early??Infinity)-(positionEvidence(b).early??Infinity)||a.number-b.number);}

// Multiplier on the horse's base win chance under the scenario, and why. 1 = no change.
export function scenarioFactor(horse:ScenarioHorse,id:PaceScenarioId,lead:boolean,leaderCount:number){
 if(id==="baseline")return {factor:1,fit:"中立" as const,reason:"基本の並び（展開の仮定なし）。"};
 const table=SCENARIO_FACTORS[id],word=SCENARIO_WORD[id];
 if(lead&&table.leader){
  return {factor:table.leader,fit:fitOf(table.leader),reason:`この馬が${leaderCount>1||id==="duel"?"先頭争い（1・2番手）":"先頭"}で運ぶ前提。過去の中央で${word}レースのとき、実際に${id==="duel"||id==="closers"||leaderCount>1?"1・2番手":"先頭"}で回った馬は人気の見込みの${times(table.leader)}勝っています。`};
 }
 const known=(styles as readonly string[]).includes(horse.style);
 if(id==="sustain"){
  const ev=positionEvidence(horse);
  if(!ev.samples)return {factor:1,fit:"未判定" as const,reason:"進出傾向の通過順がない。"};
  const advance=ev.advances>=Math.ceil(ev.samples/2),base=known?table.styles[horse.style as Style]:1,factor=base*(advance?table.advance!:table.steadyRunner!);
  return {factor,fit:fitOf(factor),reason:`近${ev.samples}走中${ev.advances}走で位置を上げた${advance?"進出型":""}。過去の中央で${word}レースのとき、${advance?"進出型":"位置を上げない型"}${known?`の${horse.style}`:""}は普段の${times(factor)}の勝ち数でした。`};
 }
 if(!known)return {factor:1,fit:"未判定" as const,reason:"脚質データ不足のため相性は未判定。"};
 const factor=table.styles[horse.style as Style];
 return {factor,fit:fitOf(factor),reason:`過去の中央で${word}レースのとき、${horse.style}の馬は普段の${times(factor)}の勝ち数でした。`};
}

export function scenarioView(horses:ScenarioHorse[],id:PaceScenarioId,leaders:number[],context?:{course:string;league?:"jra"|"nar"}){
 const chosen=new Set(leaders.filter(n=>horses.some(h=>h.number===n))),scenario=PACE_SCENARIOS.find(s=>s.id===id)??PACE_SCENARIOS[0];
 const market=marketReady(horses),field=horses.length,order=[...chosen];
 const rows=horses.map(horse=>{const evidence=positionEvidence(horse),lead=chosen.has(horse.number),known=(styles as readonly string[]).includes(horse.style);
  const {factor,fit,reason}=scenarioFactor(horse,id,lead,chosen.size);
  const style=styles.indexOf(horse.style as Style),fallback=evidence.early??(style>=0?1+style*Math.max(1,(field-1)/4):null);
  // The trained corner estimate where it applies; the selected leaders run in front through the 4角
  // (in past JRA races the actual first-corner leader was still about 1.3〜1.5番手 at the 4角 at any pace).
  const at=(stage:0|1|2|3|4)=>lead?order.indexOf(horse.number)*0.5-100:(context?predictCorner(horse,stage,field,context.course,{league:context.league,market})?.position:undefined)??fallback;
  return {horse,evidence,fit:known||lead||id==="sustain"?fit:"未判定" as const,reason,factor,positions:{0:at(0),1:at(1),2:at(2),3:at(3),4:at(4)} as Record<0|1|2|3|4,number|null>};
 });
 // Normalize to ordinal slots; never show an invented decimal/error interval.
 for (const stage of [0,1,2,3,4] as const) {
  const ordered=rows.filter(r=>r.positions[stage]!==null).sort((a,b)=>a.positions[stage]!-b.positions[stage]! || a.horse.number-b.horse.number);
  ordered.forEach((r,i)=>{r.positions[stage]=i+1;});
 }
 const warnings:string[]=[];if(id==="lone"&&chosen.size!==1)warnings.push("単騎逃げは先頭に立つ馬を1頭選んで比較してください。");if(id==="duel"&&chosen.size<2)warnings.push("逃げ争い激化は競り合う馬を2頭以上選ぶと比較しやすくなります。");if(rows.some(r=>chosen.has(r.horse.number)&&r.horse.style!=="逃げ"))warnings.push("普段は逃げ以外の馬を選んでいます。今回は前へ行く仮定です。");return {scenario,rows,warnings};
}

// Base win chance (the 展開ビュー goal order: AI＋オッズ, or 1着適性 before odds) times the
// scenario multiplier. Past JRA races where each pace really happened were used to size the
// multipliers; the old fixed ±2〜3 rank moves made the order worse even in those races.
export function scenarioRanking(horses:ScenarioHorse[],id:PaceScenarioId,leaders:number[],roleReady:boolean,league?:"jra"|"nar"){
 if(!roleReady)return [];
 if(horses.some(h=>typeof h.firstProbability!=="number"||!Number.isFinite(h.firstProbability)||h.firstProbability<0||h.firstProbability>1))return [];
 const validLeaders=[...new Set(leaders.filter(n=>horses.some(h=>h.number===n)))];
 if(id==="lone"&&validLeaders.length!==1||id==="duel"&&validLeaders.length<2)return [];
 if(roleOrder(horses,"first").length!==horses.length)return [];
 const scored=replayFinishScores(horses,league);if(!scored)return [];
 const view=scenarioView(horses,id,validLeaders);
 const base=[...horses].sort((a,b)=>scored.score.get(b.number)!-scored.score.get(a.number)!||a.number-b.number);
 return base.map((horse,i)=>{
  const row=view.rows.find(r=>r.horse.number===horse.number)!;
  return {horse,baseRank:i+1,referenceScore:scored.score.get(horse.number)!+Math.log(row.factor),factor:row.factor,reason:row.reason};
 }).sort((a,b)=>b.referenceScore-a.referenceScore||a.baseRank-b.baseRank).map((row,i)=>({...row,rank:i+1,shift:row.baseRank-(i+1)}));
}

// Explicit, reproducible assumptions for comparing mutually exclusive scenarios.
export function scenarioLeaders(horses:ScenarioHorse[],id:PaceScenarioId,selected:number[]){
 const chosen=[...new Set(selected.filter(n=>horses.some(h=>h.number===n)))];
 const candidates=escapeCandidates(horses).map(h=>h.number);
 if(id==="lone")return (chosen.length?chosen:candidates).slice(0,1);
 if(id==="duel"&&chosen.length<2)return [...new Set([...chosen,...candidates])].slice(0,2);
 return chosen;
}
export function scenarioComparison(horses:ScenarioHorse[],selected:number[],roleReady:boolean,league?:"jra"|"nar"){
 return PACE_SCENARIOS.map(scenario=>{const leaders=scenarioLeaders(horses,scenario.id,selected);return {scenario,leaders,ranking:scenarioRanking(horses,scenario.id,leaders,roleReady,league)};});
}
