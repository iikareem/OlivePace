import {createStore,del,get,set} from "idb-keyval";
import {publicConfig} from "@/lib/supabase/config";
import type {Stored} from "./state";

const project=publicConfig()?.url??"unconfigured";
const marker=project+":last-verified";
const key=(id:string)=>project+":account:"+id;
const db=createStore("olivepace-v1","records");

export const cachedAccount=()=>get<string>(marker,db);
export const rememberAccount=(id:string)=>set(marker,id,db);
export const loadCache=(id:string)=>get<Stored>(key(id),db);
export const saveCache=(record:Stored)=>set(key(record.owner),record,db);
export async function forgetAccount(id:string) {
  if(await cachedAccount()===id)await del(marker,db);
  await del(key(id),db);
}
