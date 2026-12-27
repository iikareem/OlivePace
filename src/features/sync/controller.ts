import {browserClient} from "@/lib/supabase/browser";
import {emptyData, type Data} from "../workspace/model";
import {dataSchema} from "../data/schema";
import {acknowledge,enqueue,materialize,onlyFirst,reconcile,type Remote,type Stored} from "./state";
import {adjustClock} from "./clock-source";
import {loadCache,rememberAccount,saveCache} from "./cache";

export type Status="loading"|"syncing"|"synced"|"offline"|"error"|"expired"|"conflict"|"storage";
export type View={status:Status;data?:Data;pending:boolean;remote?:Remote};

export class AccountSync {
  private client=browserClient();
  private cache?:Stored;
  private remote?:Remote;
  private writing=false;
  private disposed=false;
  private verified=false;
  private again=false;
  private retries=0;
  private retryTimer?:number;
  private channel?:ReturnType<typeof this.client.channel>;
  private storageFailed=false;
  private saving=Promise.resolve();
  private poll?:number;
  private tab?:BroadcastChannel;

  constructor(private owner:string,private render:(view:View)=>void) {}

  private status(status:Status) {
    if(this.disposed)return;
    this.render({status:this.storageFailed && !["expired","conflict"].includes(status)?"storage":status,
      data:this.cache?materialize(this.cache):undefined,
      pending:!!this.cache?.queue.length,remote:this.remote});
  }

  private store(cache:Stored) {
    this.cache=cache;
    this.saving=this.saving.then(async()=>{
      if(this.disposed)return;
      try {await saveCache(cache);this.storageFailed=false;}
      catch {this.storageFailed=true;this.status("storage");}
    });
    return this.saving;
  }

  async start(onlineIdentity:boolean) {
    try {
      if(onlineIdentity)await rememberAccount(this.owner);
      const cached=await loadCache(this.owner);
      if(this.disposed)return;
      if(cached?.owner===this.owner) {
        dataSchema.parse(materialize(cached));
        this.cache=cached;
      }
    } catch { this.storageFailed=true; }
    if(this.disposed)return;
    this.status(navigator.onLine?"syncing":"offline");
    window.addEventListener("online",this.reconnect);
    window.addEventListener("offline",this.disconnect);
    document.addEventListener("visibilitychange",this.wake);
    if("BroadcastChannel" in window) {
      this.tab=new BroadcastChannel("olivepace:"+this.owner);
      this.tab.onmessage=event=>{
        if(event.data==="signout"){this.stop();location.replace("/sign-in");}
        else void this.sync();
      };
    }
    this.poll=window.setInterval(this.wake,60000);
    await this.sync();
  }

  private wake=()=>{if(!document.hidden)void this.sync();};
  private reconnect=()=>{this.verified=false;void this.sync();};
  private disconnect=()=>{this.verified=false;this.status(this.remote?"conflict":"offline");};

  private async verify(){
    const {data:{user},error}=await this.client.auth.getUser();
    if(error && error.status===0)throw error;
    if(!user?.email_confirmed_at || user.id!==this.owner) {
      this.status("expired");return false;
    }
    this.verified=true;
    if(!this.channel && !this.disposed) {
      this.channel=this.client.channel("olivepace-"+this.owner)
        .on("postgres_changes",{event:"UPDATE",schema:"public",table:"profiles",filter:"user_id=eq."+this.owner},
          (message)=>{if(Number(message.new.revision)>(this.cache?.revision??0))void this.sync();})
        .subscribe();
    }
    return true;
  }

  private async fetchRemote() {
    const requested=Date.now();
    const {data,error}=await this.client.rpc("olive_read");
    if(error)throw error;
    const remote:Remote=data;
    if(remote.owner!==this.owner)throw new Error("Account mismatch");
    adjustClock(remote.serverMs,requested);
    if(remote.record)remote.record=dataSchema.parse(remote.record);
    return remote;
  }

  private applyRemote(remote:Remote) {
    if(this.disposed)return;
    const next=this.cache?reconcile(this.cache,remote):
      {owner:this.owner,revision:remote.revision,base:remote.record??emptyData(),queue:[]};
    if(next===null){
      this.remote=remote;
      this.status("conflict");
    } else if(next!==this.cache)void this.store(next);
  }

  update=(patch:Partial<Data>,replace=false)=>{
    if(this.disposed||!this.cache||this.remote)return;
    const record=enqueue(this.cache,patch,replace);
    void this.store(record);
    this.status(navigator.onLine?"syncing":"offline");
    void this.sync();
  };

  resolve=(version:"server"|"local")=>{
    if(!this.remote?.record||!this.cache)return;
    const local=materialize(this.cache);
    const cache={owner:this.owner,base:this.remote.record,revision:this.remote.revision,queue:[]};
    this.remote=undefined;
    void this.store(cache);
    if(version==="local")this.update(local,true);
    else {this.status("syncing");void this.sync();}
  };

  sync=async()=>{
    if(this.disposed||this.remote)return;
    if(!navigator.onLine){this.disconnect();return;}
    if(this.writing){this.again=true;return;}
    this.writing=true;
    clearTimeout(this.retryTimer);
    try {
      if(!this.verified && !await this.verify())return;
      if(this.disposed)return;
      // Replay the exact ID before reconciling. A lost response can mean the
      // operation already committed, including a completed session and rewards.
      for(;;){
        while(!this.disposed && this.cache?.queue.length) {
          const current=this.cache;
          const op=current.queue[0]!;
          await this.saving;
          if(this.disposed)return;
          const {data,error}=await this.client.rpc("olive_commit",{
            p_owner:this.owner,p_revision:current.revision,p_operation:op.id,
            p_record:dataSchema.parse(onlyFirst(current)),
          });
          if(error)throw error;
          if(this.disposed)return;
          if(data.status==="conflict"){
            this.applyRemote(await this.fetchRemote());
            if(this.remote)return;
            continue;
          }
          if(!["ok","replay"].includes(data.status))throw new Error("Missing acknowledgement");
          await this.store(acknowledge(this.cache,op.id,data.revision));
          this.tab?.postMessage("refresh");
        }
        if(this.disposed)return;
        this.applyRemote(await this.fetchRemote());
        if(this.remote||!this.cache?.queue.length)break;
      }
      if(!this.remote) {
        this.retries=0;
        this.status("synced");
      }
    } catch {
      this.verified=false;
      this.status(navigator.onLine?"error":"offline");
      if(!this.disposed && navigator.onLine) {
        this.retryTimer=window.setTimeout(this.sync,Math.min(60_000,1500*2**this.retries++));
      }
    } finally {
      this.writing=false;
      if(this.again){this.again=false;if(this.verified)void this.sync();}
    }
  };

  stop(signingOut=false){
    this.disposed=true;
    clearTimeout(this.retryTimer);
    clearInterval(this.poll);
    if(signingOut)this.tab?.postMessage("signout");
    this.tab?.close();
    window.removeEventListener("online",this.reconnect);
    window.removeEventListener("offline",this.disconnect);
    document.removeEventListener("visibilitychange",this.wake);
    if(this.channel)void this.client.removeChannel(this.channel);
    return this.saving;
  }
}
