import {loadCharacters} from "./character-storage";
import {loadChatSessions,pushChatMessage,type ChatSession} from "./chat-storage";
import {sessionMatchesChatScope,characterMatchesChatScope,resolveChatAccountUserIdentity} from "./chat-scope-storage";
import {formatIsoDate} from "./calendar-utils";
import {policy,todayNames,permissions,effectiveHolidayRule,type Action} from "./calendar-occasions";
import {loadApiConfigs,loadBindingConfig,resolveBinding} from "./settings-storage";
import {isKvHydrated,kvGet,kvUpdatePersisted} from "./kv-db";
import {changeFacingTurns,loadFacingMeetings,facingDefaultMeeting} from "./facing-storage";

const runKey="ai_phone_occasion_runs_v1";
export function eligible(s:ChatSession,now:Date){
  const p=policy(s.contactId),time=now.toTimeString().slice(0,5);
  const within=(from:string,to:string)=>from<=time&&time<to;
  if (!p.aware || !p.active || s.isGroup || s.isMuted || s.isBlacklisted) return false;
  return Object.keys(p.rules ?? {}).some(key => {
    const r = effectiveHolidayRule(p, key);
    return r.active && within(r.from, r.to);
  }) && sessionMatchesChatScope(s) && characterMatchesChatScope(s.contactId);
}
export function decision(raw:string,allowed:Action[]){
  try{
    const data=JSON.parse(raw.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,""));
    if(!allowed.includes(data.action)||!Object.hasOwn(permissions,data.action)||typeof data.text!=="string"||!data.text.trim())return;
    return {action:data.action as Action,text:data.text.trim().slice(0,500)};
  }catch{return;}
}
export async function claim(day:string,id:string,now:number){
  let ok=false;
  await kvUpdatePersisted(runKey,raw=>{
    const old=JSON.parse(raw||"{}");
    const ids:string[]=old.day===day?old.ids:[];
    if(ids.includes(id)||now-old.last<90000)return raw!;
    ok=true;
    return JSON.stringify({day,ids:[...ids,id],last:now});
  });
  return ok;
}
async function run(){
  if(!isKvHydrated()||document.visibilityState!=="visible")return;
  const now=new Date(),day=formatIsoDate(now);
  const previous=JSON.parse(kvGet(runKey)||"{}");
  for(const session of loadChatSessions()){
    if(!eligible(session,now))continue;
    const id=session.contactId;
    const identity=resolveChatAccountUserIdentity(session.chatAccountId,id);
    const scope={characterId:id,identityId:identity?.id??null};
    const token=JSON.stringify([id,scope.identityId,session.chatAccountId]);
    if(previous.day===day&&previous.ids.includes(token))continue;
    const names=todayNames(scope,day,"active",now.toTimeString().slice(0,5));
    const authorized=()=>document.visibilityState==="visible"&&formatIsoDate(new Date())===day&&
      JSON.stringify(names)===JSON.stringify(todayNames(scope,day,"active",new Date().toTimeString().slice(0,5)));
    if(!names.length)continue;
    const character=loadCharacters().find(c=>c.id===id);
    const slot=resolveBinding(loadBindingConfig(),id,"calendar");
    const api=loadApiConfigs().find(a=>a.id===slot.apiConfigId);
    if(!api||!character)continue;
    const meeting=()=>facingDefaultMeeting(loadFacingMeetings(id,scope.identityId).filter(m=>!m.groupId&&(m.participantIds?.length??1)<=1));
    const allowed=policy(id).allow.filter(a=>Object.hasOwn(permissions,a)&&(a!=="offline"||meeting()));
    if(!allowed.length||!await claim(day,token,Date.now()))continue;
    const {sendLLMRequest}=await import("./chat-engine");
    const current=loadChatSessions().find(s=>s.id===session.id);
    if(!current||!eligible(current,new Date())||current.contactId!==id||current.chatAccountId!==session.chatAccountId||
      (resolveChatAccountUserIdentity(current.chatAccountId,id)?.id??null)!==scope.identityId||
      !authorized()||!allowed.every(a=>policy(id).allow.includes(a)))return;
    const instruction=policy(id).allowSilence===false
      ? '必须选一种可用互动，不得沉默。只返回 JSON {"action":"所选方式","text":"内容"}。'
      : '自主选择一种互动或沉默。只返回 JSON {"action":"所选方式或silent","text":"内容"}。';
    const raw=await sendLLMRequest(api,null,[
      {role:"system",content:"你是"+character.name+"。"+character.persona+"\n今天是"+day+"。根据性格和关系，"+instruction+"可选："+allowed.map(a=>a+"="+permissions[a]).join("、")+"。礼物卡片只写礼物名，面对面送礼写送礼动作与台词，邀请写见面内容。朋友圈不透露他人隐私。"},
      {role:"user",content:JSON.stringify({对象:identity?.name||"用户",日历:names})}
    ],[],{characterName:character.name},{appId:"calendar",appTags:["calendar"]});
    const choice=decision(raw,allowed);
    if(!choice)return;
    const {action,text}=choice;
    const valid=()=>{
      const s=loadChatSessions().find(s=>s.id===session.id);
      return s&&s.contactId===id&&s.chatAccountId===session.chatAccountId&&authorized()&&eligible(s,new Date())&&policy(id).allow.includes(action)&&formatIsoDate(new Date())===day&&
        (resolveChatAccountUserIdentity(s.chatAccountId,id)?.id??null)===scope.identityId&&document.visibilityState==="visible";
    };
    if(!valid())return;
    if(action==="moment"){
      const moments=await import("./moments-storage");
      await moments.hydrateMomentsStorage();
      if(valid())moments.addMomentPost({authorType:"character",authorId:id,content:text,visibility:[id],userIdentityId:identity?.id,chatAccountId:session.chatAccountId});
    }else if(action==="offline"){
      const m=meeting();
      if(m)await changeFacingTurns(m,turns=>[...turns,{...m.scene,sceneName:m.scene?.sceneName||"见面",id:crypto.randomUUID(),speakerId:id,speakerName:character.name,role:"assistant",kind:"text",text,at:new Date().toISOString()}]);
    }else{
      const base={sessionId:session.id,role:"assistant" as const,content:text};
      if(action==="invite")pushChatMessage({...base,mediaType:"meeting_invite",mediaData:{meetingInviteStatus:"pending",meetingInviteTitle:names.join(" · ")+"见面邀请",meetingInviteDescription:text,meetingInviteCharacterId:id,meetingInviteCharacterName:character.name}});
      else if(action==="gift")pushChatMessage({...base,mediaType:"gift",mediaData:{giftName:text,label:text,giftSentAt:new Date().toISOString(),giftPriceLabel:"心意礼物",giftMerchantLabel:"角色赠礼"}});
      else if(action==="chat")pushChatMessage(base);
    }
    return;
  }
}
let running=false;
export async function tickOccasions(){
  if(running)return;
  running=true;
  try{
    if(navigator.locks)await navigator.locks.request("float-occasion",{ifAvailable:true},lock=>lock?run():undefined);
    else await run();
  }finally{running=false;}
}
