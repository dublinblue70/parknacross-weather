/* Optional provider status is independent of core health and check counts. */
(() => {
  const check=async()=>{
    const el=document.getElementById("klimaHealthText");if(!el)return;
    try {
      const base=globalThis.PARKNACROSS_API_BASE||"https://parknacross-weather.dave-s-carter.workers.dev";
      const r=await fetch(base+"/additional-networks-status",{cache:"no-store",signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error("Unavailable");
      const k=(await r.json()).klima;
      if(!k){el.textContent="Awaiting Worker deployment.";return;}
      if(!k.configured){el.textContent="Registered; upload configuration pending.";return;}
      const a=k.last_attempt;
      if(!a){el.textContent="Configured; awaiting first upload.";return;}
      if(a.state!=="accepted_not_display_verified"){el.textContent="Last upload failed; existing networks are unaffected.";return;}
      const age=Date.now()-Number(a.observation_epoch)*1000;
      el.textContent=Number.isFinite(age)&&age>=0&&age<300000?"Upload acknowledged; public display not yet verified.":"Last acknowledged upload is stale or its time is unavailable.";
    }catch{el.textContent="Klima relay status unavailable; this does not indicate a core station outage.";}
  };
  document.addEventListener("DOMContentLoaded",()=>{check();document.getElementById("refreshButton")?.addEventListener("click",check);(globalThis.ParknacrossRefresh?.every||setInterval)(check,60000);});
})();
