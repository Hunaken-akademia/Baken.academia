import test from 'node:test';import assert from 'node:assert/strict';
import {processChatEmail,chatNotificationEmail,adminRecipients} from '../lib/support-chat-email.mjs';
import {chatAction} from '../lib/support-chat.mjs';
function fakeDb({row,message,thread}){const saved=[];return {saved,db:{rpc:async()=>row?[row]:[],query:async t=>t==='rein_chat_messages'?(message?[message]:[]):[thread],patch:async(_t,p,b)=>{saved.push({p,b});}}};}
const ok=async()=>({ok:true,json:async()=>({id:'re_1'})});
test('member message goes to every admin address from the env, never to an address stored in the DB',async()=>{
  const {db,saved}=fakeDb({row:{message_id:7,recipient:'admin',attempts:1},message:{id:7,email:'m@example.com',sender:'user'},thread:{admin_read_id:3,user_read_id:0}});
  let sent;const r=await processChatEmail({db,apiKey:'k',adminEmails:'Owner@Example.com, second@example.com',fetchImpl:async(_u,i)=>{sent={...JSON.parse(i.body),key:i.headers['Idempotency-Key']};return ok();}},7);
  assert.equal(r.status,'sent');assert.deepEqual(sent.to,['owner@example.com','second@example.com']);assert.match(sent.subject,/【REIN】利用者から/);assert.equal(sent.key,'rein-chat-7');
  assert.equal(saved[0].b.status,'sent');assert.equal(saved[0].p.status,'eq.sending');
});
test('admin reply goes to the member; already-read messages are skipped; failures retry or stop',async()=>{
  assert.deepEqual(chatNotificationEmail({recipient:'m@example.com'},['o@example.com']).to,['m@example.com']);
  let f=fakeDb({row:{message_id:9,recipient:'m@example.com',attempts:1},message:{id:9,email:'m@example.com',sender:'admin'},thread:{user_read_id:9}});
  assert.equal((await processChatEmail({db:f.db,apiKey:'k',adminEmails:'',fetchImpl:()=>{throw new Error('should not send');}})).status,'skipped');
  f=fakeDb({row:{message_id:9,recipient:'m@example.com',attempts:1},message:{id:9,email:'m@example.com',sender:'admin'},thread:{user_read_id:0}});
  await processChatEmail({db:f.db,apiKey:'k',fetchImpl:async()=>({ok:false,status:503,json:async()=>({})})});assert.equal(f.saved[0].b.status,'pending');
  f=fakeDb({row:{message_id:9,recipient:'m@example.com',attempts:1},message:{id:9,email:'m@example.com',sender:'admin'},thread:{user_read_id:0}});
  await processChatEmail({db:f.db,apiKey:'k',fetchImpl:async()=>({ok:false,status:422,json:async()=>({})})});assert.equal(f.saved[0].b.status,'failed');
  f=fakeDb({row:{message_id:7,recipient:'admin',attempts:1},message:{id:7,email:'m@example.com',sender:'user'},thread:{admin_read_id:0}});
  await processChatEmail({db:f.db,apiKey:'k',adminEmails:'',fetchImpl:ok});assert.equal(f.saved[0].b.status,'pending');
  assert.deepEqual(adminRecipients('bad, a@b.co;A@B.co'),['a@b.co']);
});
test('sending a chat message tries the email once, and a failed email does not fail the send',async()=>{
  const rid='5c721130-8463-49be-bbaf-ae1424cce02b';const tried=[];
  const ctx={member:{email:'m@example.com'},admin:false,query:async()=>[],rpc:async()=>42,notify:async id=>{tried.push(id);throw new Error('down');}};
  assert.deepEqual(await chatAction(ctx,'POST',{},{message:'hi',requestId:rid}),{ok:true});assert.deepEqual(tried,[42]);
});
