// In-memory stand-ins for every delivery channel and the calendar API.
const {load,mock,assert}=require("./helpers/component-test-env.cjs");
async function main(){
  const kv=load("lib/kv-db.ts");await kv.hydrateKvDb();
  const oldDate=Date;
  let now=+new oldDate(2026,4,20,12);
  global.Date=class extends oldDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};
  Object.defineProperty(document,"visibilityState",{value:"visible"});
  let session,action,requests=0;
  const delivered=[];
  mock("lib/character-storage.ts",{loadCharacters:()=>[{id:session.contactId,name:"甲",persona:"测试"}]});
  mock("lib/chat-storage.ts",{loadChatSessions:()=>[session],pushChatMessage:m=>delivered.push(m.mediaType||"chat")});
  mock("lib/chat-scope-storage.ts",{sessionMatchesChatScope:()=>true,characterMatchesChatScope:()=>true,resolveChatAccountUserIdentity:()=>({id:"me"})});
  mock("lib/settings-storage.ts",{loadBindingConfig:()=>({}),resolveBinding:()=>({apiConfigId:"test"}),loadApiConfigs:()=>[{id:"test"}]});
  mock("lib/chat-engine.ts",{sendLLMRequest:async()=>{requests++;if(action==="revoke")session.isMuted=true;return JSON.stringify({action:action==="revoke"?"chat":action,text:"节日"});}});
  mock("lib/moments-storage.ts",{hydrateMomentsStorage:async()=>{},addMomentPost:()=>delivered.push("moment")});
  mock("lib/facing-storage.ts",{loadFacingMeetings:()=>[{}],facingDefaultMeeting:()=>({}),changeFacingTurns:async(m,fn)=>{assert.equal(fn([])[0].role,"assistant");delivered.push("offline");}});
  mock("lib/memory-calendar.ts",{loadMemoryCalendar:()=>({records:[],hidden:[]})});
  const c=load("lib/calendar-occasions.ts"),a=load("lib/occasion-interaction.ts");
  await c.changeConfig(x=>{x.policies.global={active:true,aware:false,allow:Object.keys(c.permissions)};});
  for(action of ["chat","moment","gift","invite","offline","silent","revoke"]){
    session={id:action,contactId:action};
    await Promise.all([a.tickOccasions(),a.tickOccasions()]);
    now+=120000;
    await a.tickOccasions();
  }
  assert.deepEqual(delivered,["chat","moment","gift","meeting_invite","offline"]);
  assert.equal(requests,7);
  console.log("PASS simulated dispatch, silence, mid-request mute and concurrency");
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
