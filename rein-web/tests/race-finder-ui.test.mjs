import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const bundle=await build({entryPoints:[path.join(here,'race-finder-fixture.tsx')],bundle:true,write:false,platform:'browser',jsx:'automatic',alias:{'@':path.resolve(here,'..')},define:{'process.env.NODE_ENV':'"production"'}});
const now=Date.now(),row=(id,kind,offset,extra={})=>({raceId:`2026102836${id}`,venue:'門別',number:Number(id),start:'16:20',startsAt:now+offset*60_000,title:`門別 ${Number(id)}R テスト`,course:'ダート',kind,effective:kind==='rough'?7.2:4.1,field:12,favorite:{name:'人気馬',odds:2.4},oddsAt:new Date(now).toISOString(),result:null,verified:true,...extra});
const rows=[row('01','rough',-60,{result:{payout:23450,selection:'3-8-1',popularity:71}}),row('02','rough',-30,{result:{payout:4200,selection:'1-2-5',popularity:9}}),row('03','rough',-20,{verified:false,result:{payout:51200,selection:'9-1-2',popularity:120}}),row('04','rough',40,{value:2}),row('05','solid',50,{teppan:true}),row('06',null,70),row('07',null,140)];
test('one list shows every upcoming race in start order with its tags, filters by group, reviews finished ones and opens a race',async()=>{
  const dom=new JSDOM('<div id="root"></div><p id="opened"></p>',{runScripts:'outside-only',url:'https://rein.test'});
  try{
    const favorites={date:'2026-10-28',horses:[],jockeys:[{key:'nar:1',name:'騎手A',memo:'逃げると強い'}],matches:[{raceId:'202610283606',title:'門別 6R テスト',start:'17:30',items:[{number:3,horse:'注目馬',jockey:'騎手A',reasons:['jockey'],memo:'逃げると強い'}]}]};
    dom.window.fetch=async url=>{
      if(url==='/api/nar/favorites?day=today')return {ok:true,json:async()=>favorites};
      assert.equal(url,'/api/nar/race-finder');return {ok:true,json:async()=>({date:'2026-10-28',league:'nar',generatedAt:new Date(now).toISOString(),rows})};};
    dom.window.eval(bundle.outputFiles[0].text);
    const tick=()=>new Promise(r=>setTimeout(r,120));await tick();
    const doc=dom.window.document,section=doc.querySelector('[data-testid="race-finder"]');
    assert.equal(section.getAttribute('aria-label'),'これからの狙い目レース');
    const tab=label=>[...section.querySelectorAll('[aria-label="レースの区分"] button')].find(b=>b.textContent.startsWith(label));
    const items=()=>[...section.querySelectorAll('[data-testid="finder-list"] > li')];
    // すべて：これから発走の4レースが発走順に並び、札が付く。
    assert.equal(tab('すべて').getAttribute('aria-pressed'),'true');
    assert.match(tab('すべて').textContent,/すべて4$/);
    assert.deepEqual(items().map(li=>li.textContent.match(/門別\dR/)[0]),['門別4R','門別5R','門別6R','門別7R']);
    assert.match(items()[0].textContent,/荒れそう.*妙味馬 2頭/);
    assert.match(items()[1].textContent,/◎ 鉄板.*固め/);
    // 判定待ちのレースは札の代わりに、いつ判定するかを出す。お気に入りの出走とメモの1行目も同じ行に出る。
    assert.match(items()[2].textContent,/⭐ お気に入り 1頭.*オッズ集計中/);
    assert.match(items()[2].textContent,/3 注目馬（騎手A）📝 逃げると強い/);
    const from=new Date(now+65*60_000+9*3600_000).toISOString().slice(11,16);
    assert.ok(items()[3].textContent.includes(`${from}ごろから判定`));
    items()[0].querySelector('button').click();
    assert.equal(doc.getElementById('opened').textContent,'202610283604');
    // 区分で絞り込む。
    assert.match(tab('荒れそう').textContent,/荒れそう1$/);
    assert.match(tab('◎ 鉄板').textContent,/1$/);assert.match(tab('妙味馬').textContent,/1$/);assert.match(tab('⭐ お気に入り').textContent,/1$/);
    tab('⭐ お気に入り').click();await tick();
    assert.deepEqual(items().map(li=>li.textContent.match(/門別\dR/)[0]),['門別6R']);
    tab('荒れそう').click();await tick();
    assert.match(section.querySelector('[data-testid="finder-reference"]').textContent,/3連単万馬券 73.7%（168\/228R）/);
    assert.equal(items().length,1);
    section.querySelector('input[type="checkbox"]').click();await tick();
    assert.equal(items().length,4);
    assert.match(section.querySelector('[data-testid="finder-review"]').textContent,/○1\s*✕1（50%）/);
    assert.equal(section.querySelectorAll('[data-finder-hit="hit"]').length,1);
    assert.match(section.textContent,/参考外51,200円/);
    tab('◎ 鉄板').click();await tick();
    assert.match(section.querySelector('[data-testid="teppan-note"]').textContent,/1番人気の勝率/);
    assert.match(items()[0].textContent,/門別5R/);
    items()[0].querySelector('button').click();
    assert.equal(doc.getElementById('opened').textContent,'202610283605');
  }finally{dom.window.close();}
});
