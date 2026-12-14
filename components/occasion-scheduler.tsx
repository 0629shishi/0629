"use client";
import {useEffect} from "react";
export function OccasionScheduler(){
  useEffect(()=>{
    let disposed=false;
    const timer=setInterval(()=>{
      if(document.visibilityState==="visible")void import("@/lib/occasion-interaction")
        .then(m=>disposed?undefined:m.tickOccasions()).catch(e=>console.warn("节日互动未完成",e));
    },60000);
    return ()=>{disposed=true;clearInterval(timer);};
  },[]);
  return null;
}
