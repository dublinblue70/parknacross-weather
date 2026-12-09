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
      const mode=k.transport==="http"?"http":"https";
      const prefix=mode==="http"?"HTTP (unencrypted) · ":"";
      const show=message=>{el.textContent=prefix+message;};
      if(a&&(a.transport||"https")!==mode){show("Transport changed; awaiting first upload in this mode.");return;}
      if(!a){show("Configured; awaiting first upload.");return;}
      if(a.state!=="accepted_not_display_verified"){
        const code=Number(a.http_status);
        if(code===526||a.reason==="provider_tls_certificate_invalid"){show("Klima HTTPS certificate validation failed (HTTP 526). Provider action required; no automatic HTTP fallback. Existing networks unaffected.");}
        else if(code===525||a.reason==="provider_tls_handshake_failed"||a.reason==="tls_connection_failed"){show("Klima secure connection failed. Provider TLS configuration needs checking; existing networks unaffected.");}
        else if(a.reason==="authentication_rejected"){show("Klima rejected the upload credentials; check the private path in provider settings.");}
        else if(a.reason==="redirect_not_followed"||(code>=300&&code<400)){show("Klima returned a redirect; not followed. Confirm the provider supports the selected protocol.");}
        else {show("Last Klima upload failed"+(Number.isInteger(code)&&code>=100&&code<=599?" (HTTP "+code+")":"")+"; existing networks unaffected.");}
        return;
      }
      const age=Date.now()-Number(a.observation_epoch)*1000;
      show(Number.isFinite(age)&&age>=0&&age<300000?"Upload acknowledged; public display not yet verified.":"Last acknowledged upload is stale or its time is unavailable.");
    }catch{el.textContent="Klima relay status unavailable; this does not indicate a core station outage.";}
  };
  document.addEventListener("DOMContentLoaded",()=>{check();document.getElementById("refreshButton")?.addEventListener("click",check);(globalThis.ParknacrossRefresh?.every||setInterval)(check,60000);});
})();
