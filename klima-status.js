/* Optional provider status is independent of core health and check counts. */
(() => {
  // Acknowledgements are not proof of a publicly visible station. Keep the directory entry pending.
  function networkLabel(k,now=Date.now()){
    if(!k)return "Registered · awaiting Worker update";
    if(!k.configured)return "Registered · upload setup pending";
    const a=k.last_attempt,mode=k.transport==="http"?"http":"https";
    if(!a||(a.transport||"https")!==mode)return "Configured · awaiting upload";
    if(a.state!=="accepted_not_display_verified")return "Upload failed"+(Number(a.http_status)>=100&&Number(a.http_status)<=599?" (HTTP "+Number(a.http_status)+")":"")+" · not yet verified";
    const age=now-Number(a.observation_epoch)*1000;
    if(!Number.isFinite(age)||age<0||age>=300000)return "Last upload stale · not yet verified";
    return "Upload acknowledged · public display unverified";
  }
  const check=async()=>{
    const el=document.getElementById("klimaHealthText"),network=document.getElementById("klimaNetworkStatus");if(!el&&!network)return;
    try {
      const base=globalThis.PARKNACROSS_API_BASE||"https://parknacross-weather.dave-s-carter.workers.dev";
      const r=await fetch(base+"/additional-networks-status",{cache:"no-store",signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error("Unavailable");
      const k=(await r.json()).klima;
      if(network)network.textContent=networkLabel(k);
      if(!el)return;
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
    }catch{if(network)network.textContent="Registered · live feed status unavailable";if(el)el.textContent="Klima relay status unavailable; this does not indicate a core station outage.";}
  };
  document.addEventListener("DOMContentLoaded",()=>{check();document.getElementById("refreshButton")?.addEventListener("click",check);(globalThis.ParknacrossRefresh?.every||setInterval)(check,60000);});
})();
