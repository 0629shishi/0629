/** Small record operations. Missing app databases are never created by a scan. */
export async function openImageRecordDb(name: string, pending = false): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => {
      if (pending) request.result.createObjectStore("pending", { keyPath: "hash" });
      else request.transaction?.abort();
    };
    request.onsuccess = () => {
      const db=request.result;
      if(pending&&!db.objectStoreNames.contains("pending")) {
        const version=db.version+1;db.close();const upgrade=indexedDB.open(name,version);
        upgrade.onupgradeneeded=()=>{if(!upgrade.result.objectStoreNames.contains("pending"))upgrade.result.createObjectStore("pending",{keyPath:"hash"});};
        upgrade.onsuccess=()=>{upgrade.result.onversionchange=()=>upgrade.result.close();resolve(upgrade.result);};
        upgrade.onerror=()=>reject(upgrade.error);upgrade.onblocked=()=>reject(new Error("待补图库暂时被占用，请重试。"));return;
      }
      db.onversionchange=()=>db.close();resolve(db);
    };
    request.onerror = () => request.error?.name === "AbortError" ? resolve(null) : reject(request.error);
    request.onblocked = () => reject(new Error("图片数据库被其他页面占用，请关闭其他标签页后重试。"));
  });
}
export async function* iterateImageRecords(name:string,store:string):AsyncGenerator<{key:IDBValidKey;value:any}> {
  const db=await openImageRecordDb(name);if(!db)return;
  try {
    if(!db.objectStoreNames.contains(store))return;
    let after:IDBValidKey|undefined;
    while(true) {
      const batch=await new Promise<Array<{key:IDBValidKey;value:any}>>((resolve,reject)=>{
        const rows:Array<{key:IDBValidKey;value:any}>=[],tx=db.transaction(store,"readonly");
        const request=tx.objectStore(store).openCursor(after===undefined?undefined:IDBKeyRange.lowerBound(after,true));
        request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;rows.push({key:cursor.primaryKey,value:cursor.value});if(rows.length<64)cursor.continue();};
        tx.oncomplete=()=>resolve(rows);tx.onabort=tx.onerror=()=>reject(tx.error);
      });
      for(const row of batch)yield row;
      if(batch.length<64)break;after=batch.at(-1)!.key;
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }finally{db.close();}
}
export async function readImageRecords(name: string, store: string): Promise<Array<{ key: IDBValidKey; value: any }>> {
  const db = await openImageRecordDb(name); if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(store)) return [];
    return await new Promise((resolve, reject) => {
      const result: Array<{ key: IDBValidKey; value: any }> = [], tx = db.transaction(store, "readonly");
      const request = tx.objectStore(store).openCursor();
      request.onsuccess = () => { const cursor = request.result; if (cursor) { result.push({key:cursor.primaryKey,value:cursor.value}); cursor.continue(); } };
      tx.oncomplete = () => resolve(result); tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function updateImageRecord(name: string, store: string, key: IDBValidKey, update: (current: any) => any, pending = false): Promise<any> {
  const db = await openImageRecordDb(name, pending); if (!db) return undefined;
  try {
    if (!db.objectStoreNames.contains(store)) return undefined;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(store, "readwrite"), table = tx.objectStore(store), get = table.get(key); let result: any;
      get.onsuccess = () => { try { result = update(get.result); if (result === null) table.delete(key); else if (result !== undefined) { if(table.keyPath===null)table.put(result,key);else table.put(result); }; } catch(error) { reject(error); tx.abort(); } };
      tx.oncomplete = () => resolve(result); tx.onabort = tx.onerror = () => reject(tx.error || new Error("图片数据保存失败。"));
    });
  } finally { db.close(); }
}
