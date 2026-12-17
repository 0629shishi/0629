"use client";
import { useEffect, useState } from "react";
/** A restored blob can keep the same reference: mounted images still need another read. */
export function useImageRestoreRevision() {
  const [revision,setRevision]=useState(0);
  useEffect(()=>{const refresh=()=>setRevision(value=>value+1);window.addEventListener("image-backup-restored",refresh);return()=>window.removeEventListener("image-backup-restored",refresh);},[]);
  return revision;
}
