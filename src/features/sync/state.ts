import type {Data} from "../workspace/model";

export type Remote = {owner:string;revision:number;record:Data|null;serverMs:number};
export type Pending = {id:string;captured:number;patch:Partial<Data>;replace?:boolean};
export type Stored = {owner:string;revision:number;base:Data;queue:Pending[]};

export function materialize(cache:Stored):Data {
  return cache.queue.reduce((record,item)=>item.replace?item.patch as Data:{...record,...item.patch},cache.base);
}

export function enqueue(cache:Stored,patch:Partial<Data>,replace=false):Stored {
  return {...cache,queue:[...cache.queue,{id:crypto.randomUUID(),captured:Date.now(),patch,replace}]};
}

export function acknowledge(cache:Stored,id:string,revision:number):Stored {
  const head=cache.queue[0];
  if(head?.id!==id || revision!==cache.revision+1)throw new Error("Invalid acknowledgement");
  const base=materialize({...cache,queue:[head]});
  return {...cache,revision,base,queue:cache.queue.slice(1)};
}

function equivalent(a:unknown,b:unknown):boolean {
  if (Object.is(a,b))return true;
  if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;
  if(Array.isArray(a)!==Array.isArray(b))return false;
  return [...new Set([...Object.keys(a),...Object.keys(b)])].every(key=>
    equivalent((a as Record<string,unknown>)[key],(b as Record<string,unknown>)[key]));
}

// Concurrent edits to unrelated fields can safely commute. A timer, its
// intervals and the finish effects always travel in the same transaction.
export function reconcile(cache:Stored,remote:Remote):Stored|null {
  if(cache.owner!==remote.owner)throw new Error("Account mismatch");
  if(remote.revision<=cache.revision || !remote.record)return cache;
  const changed=new Set<keyof Data>();
  for(const item of cache.queue) {
    if(item.replace)return null;
    for(const key of Object.keys(item.patch) as Array<keyof Data>)changed.add(key);
  }
  if(changed.has("history") || changed.has("clock")){
    changed.add("clock");changed.add("history");
  }
  for(const field of changed) {
    if(!equivalent(cache.base[field],remote.record[field]))return null;
  }
  return {...cache,base:remote.record,revision:remote.revision};
}

export function onlyFirst(cache:Stored) {
  return materialize({...cache,queue:cache.queue.slice(0,1)});
}
