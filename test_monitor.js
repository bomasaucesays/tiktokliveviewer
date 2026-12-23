"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {classify,advance,check}=require("./live-monitor.js");

const sample=(name,id,active=true)=>({status_code:0,data:{unique_id:name,room_id:id,
  is_live:active,live_status:active?"live":"offline"}});
test("Een oud kamernummer zonder LIVE-vlag is geen melding",()=>{
  const result=classify("demo",sample("demo","123",false));
  assert.equal(result.state,"unconfirmed");
  assert.equal(advance(undefined,result,1e9).notify,false);
});
test("Alleen de juiste publieke naam met twee positieve signalen telt",()=>{
  for (const extra of [{unique_id:"wrong"},{live_status:"unknown"},{is_live:null},{login_required:true},{is_private:true}]){
    const res=sample("demo","123");
    Object.assign(res.data,extra);
    assert.equal(classify("demo",res).state,"unknown");
  }
  assert.equal(classify("demo",{status_code:403}).state,"unknown");
});
test("Twee gelijktijdige lives, één melding per naam en uitzending",()=>{
  const sessions={};
  let now=1e9;
  for (const name of ["first","second.2"]) {
    const row=classify(name,sample(name,"9999"));
    const change=advance(sessions[name],row,now);
    assert.equal(change.notify,true);
    sessions[name]=change.next;
  }
  for(const name of ["first","second.2"]){
    const old=advance(sessions[name],{state:"unknown"},now+300000).next;
    assert.equal(advance(old,classify(name,sample(name,"9999")),now+600000).notify,false);
    assert.equal(advance(old,classify(name,sample(name,"10000")),now+600000).notify,true);
  }
});
test("Een ontbrekend sessienummer leidt niet tot herhaalde meldingen",()=>{
  const live={state:"live",room:""};
  const old=advance(undefined,live,1e9);
  assert.equal(old.notify,true);
  assert.equal(advance(old.next,live,1e9+300000).notify,false);
});
test("De controle vraagt alleen de openbare status aan zonder cookies",async()=>{
  let calls=0;
  const outcome=await check("demo.2",undefined,async(url,options)=>{
    calls++;
    assert.equal(url,"https://api.tik.tools/webcast/live_status?unique_id=demo.2");
    assert.equal(options.credentials,"omit");
    assert.equal(options.referrerPolicy,"no-referrer");
    return {ok:true,json:async()=>sample("demo.2","44")};
  });
  assert.equal(calls,1);
  assert.equal(outcome.state,"live");
});
test("Netwerkfout, weigering en limiet geven geen valse melding",async()=>{
  for (const [status,state] of [[403,"denied"],[429,"limited"],[500,"error"]]){
    const result=await check("demo",undefined,async()=>({ok:false,status,headers:{get:()=>"1000"}}));
    assert.equal(result.state,state);
    assert.equal(advance(undefined,result,1e9).notify,false);
    if(status===429) assert.equal(result.delay,1000000);
  }
  assert.equal((await check("demo",undefined,async()=>{throw Error();})).state,"error");
});
