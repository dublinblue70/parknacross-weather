(() => {
  "use strict";
  if (window.PWAlerts) return;

  const SETTINGS_KEY = "parknacross.alerts.settings.v1";
  const STATE_KEY = "parknacross.alerts.state.v1";
  const COOLDOWN_KEY = "parknacross.alerts.cooldowns.v1";
  const LIGHTNING_DISTANCES = new Set([0, 10, 15, 25, 40]);
  // Keep rain-start alerts aligned with the dashboard's rainActivity thresholds.
  const RAIN_ACTIVE_WINDOW_MS = 5 * 60 * 1000;
  const RAIN_CONFIRM_WINDOW_MS = 20 * 60 * 1000;
  const RAIN_INCREMENT_EPSILON_MM = 0.05;
  const RAIN_CONFIRM_INCREMENT_MM = 0.2;
  const RAIN_CONFIRMED_RATE_MM_H = 2.5;
  const RAIN_MAX_OBSERVATION_AGE_SECONDS = 10 * 60;

  const defaults = {
    enabled: false, explicitlyDisabled: false,
    rainStart: false,
    gust: false,
    frost: false,
    heavyRain: false,
    lightningKm: 0, gustKmh:50, heavyRainRate:10, freezingC:0, quietEnabled:false, quietStart:22, quietEnd:7
  };

  let unsavedSettings = null;
  let settingsStorageError = false;
  let settingsRestorePending = Boolean(window.PWNotificationStorage?.ready);
  let enableActionPending = false, renderedAction = null;

  const readJSON = (key, fallback) => {
    try {
      const value = JSON.parse(((key === SETTINGS_KEY || key === "parknacross:background-alerts:v1") && window.PWNotificationStorage ? window.PWNotificationStorage.getItem(key) : localStorage.getItem(key)) || "null");
      return value && typeof value === "object" ? value : fallback;
    } catch (_) {
      return fallback;
    }
  };

  const writeJSON = (key, value) => {
    try { (key === SETTINGS_KEY && window.PWNotificationStorage ? window.PWNotificationStorage : localStorage).setItem(key, JSON.stringify(value)); return true; } catch (_) { return false; }
  };

  function loadSettings() {
    const settings = { ...defaults, ...(unsavedSettings || readJSON(SETTINGS_KEY, {})) };
    // A saved background subscription is independent evidence of prior consent.
    // Old/default disabled records are not opt-outs; an explicit off always wins.
    const background = readJSON("parknacross:background-alerts:v1", null);
    if (!settings.explicitlyDisabled && background?.active === true) settings.enabled = true;
    if (settings.explicitlyDisabled === true) settings.enabled = false;
    const lightningKm = Number(settings.lightningKm || 0);
    settings.lightningKm = LIGHTNING_DISTANCES.has(lightningKm) ? lightningKm : 0;
    for(const [key,lo,hi] of [["gustKmh",20,100],["heavyRainRate",2,50],["freezingC",-5,5],["quietStart",0,23],["quietEnd",0,23]])settings[key]=usable(settings[key])?Math.max(lo,Math.min(hi,Number(settings[key]))):defaults[key];
    settings.quietEnabled=settings.quietEnabled===true;
     settings.explicitlyDisabled=settings.explicitlyDisabled===true;
    return settings;
  }

  function refreshSaveStatus() {
    const diagnostic = document.getElementById('alertsPersistenceDetails');
    const storage = window.PWNotificationStorage?.diagnostics?.();
    if (diagnostic && storage) diagnostic.textContent = settingsRestorePending ? 'Checking device backups…' : `Saved choice: ${storage.choice} · local record: ${storage.local?'present':'missing'} · IndexedDB: ${storage.indexedDB} · independent cache: ${storage.cache} · IndexedDB record: ${storage.indexedRecord||'not checked'} · cache record: ${storage.cacheRecord||'not checked'}${storage.checkedAt?' · backups checked '+new Date(storage.checkedAt).toLocaleString('en-IE'):''} · ${storage.restored?'recovered from backup':storage.choice==='not found'?'no recoverable local choice':'no recovery needed'}${storage.consentAt?' · last enable/off choice '+new Date(storage.consentAt).toLocaleString('en-IE'):''} · browser permission: ${"Notification" in window ? Notification.permission : "unsupported"} · background choice: ${storage.background?"enabled":"not enabled"}${storage.savedAt?' · last saved '+new Date(storage.savedAt).toLocaleString('en-IE'):''} · persistent browser storage: ${storage.storagePersistence||'not checked'} · local write: ${storage.localWrite||'not attempted'} · IndexedDB write: ${storage.idbWrite||'not attempted'} · cache write: ${storage.cacheWrite||'not attempted'}${storage.lastCompleteAt?' · all copies verified '+new Date(storage.lastCompleteAt).toLocaleString('en-IE'):''}${storage.lossObservedAt?' · storage loss observed '+new Date(storage.lossObservedAt).toLocaleString('en-IE'):''}. Backup verification is not proof of push delivery.${storage.background?'':' Background alerts are off; enable them separately below for delivery when the site is closed.'}`;
    const overview = document.getElementById("alertsOverview");
    if (overview) {
      const selected = loadSettings();
      const count = [selected.rainStart, selected.gust, selected.frost, selected.heavyRain, selected.lightningKm > 0].filter(Boolean).length;
      const state = settingsRestorePending ? "Restoring notification choices" : !selected.enabled ? (selected.explicitlyDisabled ? "Off on this device" : "No saved enabled choice") : canNotify() ? "Enabled on this device" : "Enabled choice saved; device permission needs checking";
      overview.textContent = `${state} · ${count} alert type${count === 1 ? "" : "s"} selected.`;
    }
    const heading=document.getElementById('alertsSaveHeading');
    if(heading)heading.textContent=settingsRestorePending?'Checking preferences':storage?.choice==='not found'?'No saved preferences':settingsStorageError?'Preferences not verified':'Notification preferences';
    const node = document.getElementById("alertsSaveStatus");
    if (node) {
      const saved = unsavedSettings !== null || readJSON(SETTINGS_KEY, null) !== null;
      node.textContent = settingsRestorePending
        ? "Checking previously saved notification choices…"
        : settingsStorageError
          ? "Your browser could not save these choices. They apply to this page only and may be lost when you leave. Allow site storage and select them again."
          : window.PWNotificationStorage?.wasRecovered?.(SETTINGS_KEY)
            ? "Your enabled notification settings were restored from the device backup."
            : saved
              ? "Saved automatically on this browser."
              : "No saved notification preferences were found on this device.";
    }
  }

  function saveSettings(changes) {
    // A caller may have waited for permission or a network request. Merge only
    // its changed fields into the latest choices, never an old snapshot.
    const settings = { ...loadSettings(), ...changes };
    if (changes.enabled === true) settings.explicitlyDisabled = false;
    if (changes.enabled === false) settings.explicitlyDisabled = true;
    // Only an actual enable/disable action may create a new consent revision.
    settingsStorageError = !writeJSON(SETTINGS_KEY, settings);
    unsavedSettings = settingsStorageError ? settings : null;
    refreshSaveStatus();
    verifyBackupsAfterSave();
    if(typeof CustomEvent==="function"&&window.dispatchEvent)window.dispatchEvent(new CustomEvent("parknacross:alert-settings", { detail: { changes } }));
    return !settingsStorageError;
  }

  function restoreBackgroundOptIn(preferences) {
    const saved = unsavedSettings || readJSON(SETTINGS_KEY, null);
    if (saved?.explicitlyDisabled === true) return false;
    if (saved?.enabled === true) return true;
    // Keep locally selected fields, filling missing ones from the authenticated
    // subscription. Never replace a current enabled choice or explicit opt-out.
    saveSettings({ ...(preferences || {}), ...(saved || {}), enabled: true, explicitlyDisabled: false });
    refreshUI();
    return true;
  }

  // Backups are checked after a save and whenever the app resumes.
  // Never interpret a failed read as an opt-out or request permission silently.
  function verifyBackupsAfterSave() {
    const storage=window.PWNotificationStorage;
    if(storage?.verify) Promise.resolve(storage.flush?.()).then(()=>storage.verify()).then(refreshSaveStatus,refreshSaveStatus);
  }
  function recheckOnResume() {
    refreshUI();
    const storage=window.PWNotificationStorage;
    if(storage?.verify) storage.verify().then(refreshUI,refreshSaveStatus);
  }

  function canNotify() {
    return "Notification" in window && Notification.permission === "granted";
  }

  function permissionText() {
    if (!("Notification" in window)) return "Notifications are not supported by this browser.";
    if (Notification.permission === "granted") return "Notifications allowed";
    if (Notification.permission === "denied") return "Notifications blocked in browser settings";
    return "Permission not requested";
  }

  function statusText(settings = loadSettings()) {
    if (!settings.enabled) {
      return canNotify()
        ? (settings.explicitlyDisabled ? "Alerts are off on this device · browser permission remains allowed" : "Browser permission is allowed, but no saved enabled choice was found. Enable notifications to restore your choice.")
        : permissionText();
    }
    return canNotify()
      ? "Alerts are on · choose the observations you want below"
      : "Your enabled choice is saved. "+permissionText()+". Allow notifications in Android/browser settings to receive alerts.";
  }

  async function showNotification(title, body, tag) {
    if (!canNotify()) return false;
    const settings=loadSettings(),hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Dublin",hour:"numeric",hourCycle:"h23"}).format(new Date()));if(settings.quietEnabled&&(settings.quietStart===settings.quietEnd||(settings.quietStart<settings.quietEnd?hour>=settings.quietStart&&hour<settings.quietEnd:hour>=settings.quietStart||hour<settings.quietEnd)))return false;
    const options = {
      body,
      tag,
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: "./index.html" }
    };

    try {
      if ("serviceWorker" in navigator) {
        const registration = await navigator.serviceWorker.ready;
        await registration.showNotification(title, options);
      } else {
        new Notification(title, options);
      }
      return true;
    } catch (error) {
      console.warn("Weather alert notification:", error);
      return false;
    }
  }

  function cooldownReady(key, milliseconds) {
    const map = readJSON(COOLDOWN_KEY, {});
    const last = Number(map[key] || 0);
    if (Date.now() - last < milliseconds) return false;
    map[key] = Date.now();
    writeJSON(COOLDOWN_KEY, map);
    return true;
  }

  function usable(value) {
    return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
  }

  function freshObservation(current) {
    const epoch = usable(current?.epoch)
      ? Number(current.epoch)
      : current?.received_at
        ? Date.parse(current.received_at) / 1000
        : NaN;
    const ageSeconds = Date.now() / 1000 - epoch;
    return Number.isFinite(epoch) && ageSeconds >= -90 && ageSeconds <= RAIN_MAX_OBSERVATION_AGE_SECONDS;
  }

  function stationDayKey(epochSeconds) {
    if (!Number.isFinite(epochSeconds)) return null;
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Dublin",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date(epochSeconds * 1000));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
  }

  function rainEvidence(current, previous, rate, total) {
    const epoch = usable(current.epoch)
      ? Number(current.epoch)
      : (current.received_at ? Date.parse(current.received_at) / 1000 : NaN);
    const ageSeconds = Date.now() / 1000 - epoch;
    const previousEpoch = usable(previous.epoch) ? Number(previous.epoch) : NaN;
    const chronological = !Number.isFinite(previousEpoch) || epoch >= previousEpoch;
    const fresh = Number.isFinite(epoch) && chronological && ageSeconds >= -90 && ageSeconds <= RAIN_MAX_OBSERVATION_AGE_SECONDS;
    const day = stationDayKey(epoch);
    const saved = Array.isArray(previous.rain_samples) ? previous.rain_samples : [];
    const samples = fresh && day
      ? saved.filter(sample => sample && sample.day === day && Number.isFinite(Number(sample.epoch)) &&
          Number(sample.epoch) <= epoch && epoch - Number(sample.epoch) <= RAIN_CONFIRM_WINDOW_MS / 1000)
      : [];

    if (fresh && day) {
      const last = samples[samples.length - 1];
      if (!last || Number(last.epoch) < epoch) {
        samples.push({ epoch, day, total, rate });
      } else if (Number(last.epoch) === epoch) {
        samples[samples.length - 1] = { epoch, day, total, rate };
      }
    }

    const totalSamples = samples.filter(sample => usable(sample.total));
    const increaseSince = (windowMs) => {
      const baseline = totalSamples.find(sample => epoch - Number(sample.epoch) <= windowMs / 1000);
      if (!baseline || total === null) return 0;
      return Math.max(0, total - Number(baseline.total));
    };
    const recentIncreaseMm = fresh ? increaseSince(RAIN_CONFIRM_WINDOW_MS) : 0;
    const activeIncreaseMm = fresh ? increaseSince(RAIN_ACTIVE_WINDOW_MS) : 0;
    const active = fresh && (rate > 0 || activeIncreaseMm >= RAIN_INCREMENT_EPSILON_MM);
    const confirmed = active && (
      rate >= RAIN_CONFIRMED_RATE_MM_H ||
      recentIncreaseMm >= RAIN_CONFIRM_INCREMENT_MM - 1e-6
    );

    return { epoch, day, fresh, samples, recentIncreaseMm, active, confirmed };
  }

  async function evaluateCurrent(current) {
    const settings = loadSettings();
    // All alerts based on the current station sample need the same freshness
    // gate. Otherwise a delayed high rain rate could notify long after it fell.
    if (window.PWBackgroundAlerts?.isActive() || window.PWBackgroundAlerts?.isChecking?.() || !settings.enabled || !canNotify() || !current || !freshObservation(current)) return;

    const previous = readJSON(STATE_KEY, {});
    const rate = usable(current.rain_rate_mm_h) ? Number(current.rain_rate_mm_h) : 0;
    const total = usable(current.rain_daily_mm) ? Number(current.rain_daily_mm) : null;
    const gust = usable(current.wind_gust_kmh) ? Number(current.wind_gust_kmh) : null;
    const temp = usable(current.temperature_c) ? Number(current.temperature_c) : null;

    const previousRate = usable(previous.rain_rate_mm_h) ? Number(previous.rain_rate_mm_h) : 0;
    const previousGust = usable(previous.wind_gust_kmh) ? Number(previous.wind_gust_kmh) : null;
    const previousTemp = usable(previous.temperature_c) ? Number(previous.temperature_c) : null;
    const rain = rainEvidence(current, previous, rate, total);

    if (
      settings.rainStart &&
      rain.confirmed &&
      !Boolean(previous.rain_confirmed) &&
      cooldownReady("rain-start", 3 * 60 * 60 * 1000)
    ) {
      const body = rate >= RAIN_CONFIRMED_RATE_MM_H
        ? `Confirmed rain is falling at ${rate.toFixed(1)} mm/h.`
        : `Confirmed rainfall has increased by at least ${RAIN_CONFIRM_INCREMENT_MM.toFixed(1)} mm in the last 20 minutes.`;
      await showNotification(
        "Rain starting at Parknacross",
        body,
        "parknacross-rain-start"
      );
    }

    if (
      settings.gust &&
      gust !== null &&
      gust >= settings.gustKmh &&
      (previousGust === null || previousGust < settings.gustKmh) &&
      cooldownReady("gust-50", 2 * 60 * 60 * 1000)
    ) {
      await showNotification(
        "Strong gust at Parknacross",
        `A gust of ${gust.toFixed(1)} km/h has been recorded.`,
        "parknacross-gust"
      );
    }

    if (
      settings.frost &&
      temp !== null &&
      temp <= settings.freezingC &&
      (previousTemp === null || previousTemp > settings.freezingC) &&
      cooldownReady("frost", 6 * 60 * 60 * 1000)
    ) {
      await showNotification(
        settings.freezingC===0?"Freezing temperature at Parknacross":"Low temperature at Parknacross",
        `Temperature is ${temp.toFixed(1)}°C.`,
        "parknacross-frost"
      );
    }

    if (
      settings.heavyRain &&
      rate >= settings.heavyRainRate &&
      previousRate < settings.heavyRainRate &&
      cooldownReady("heavy-rain", 60 * 60 * 1000)
    ) {
      await showNotification(
        "Heavy rain at Parknacross",
        `Rain rate has reached ${rate.toFixed(1)} mm/h.`,
        "parknacross-heavy-rain"
      );
    }

    writeJSON(STATE_KEY, {
      ...previous,
      epoch: current.epoch || null,
      temperature_c: temp,
      wind_gust_kmh: gust,
      rain_rate_mm_h: rate,
      rain_daily_mm: total,
      rain_day: rain.day,
      rain_samples: rain.samples,
      rain_confirmed: rain.confirmed
    });
  }

  async function evaluateLightning(lightning) {
    const settings = loadSettings();
    const threshold = Math.min(40, Math.max(0, Number(settings.lightningKm || 0)));
    if (window.PWBackgroundAlerts?.isActive() || window.PWBackgroundAlerts?.isChecking?.() || !settings.enabled || !canNotify() || threshold <= 0 || !lightning?.available) return;

    const reportedDistance = usable(lightning.distance_km)
      ? Number(lightning.distance_km)
      : usable(lightning.nearest_24h_km)
        ? Number(lightning.nearest_24h_km)
        : null;
    const distance = reportedDistance !== null && reportedDistance >= 0 && reportedDistance <= 40
      ? reportedDistance
      : null;
    const strikeEpoch = usable(lightning.last_strike_epoch)
      ? Number(lightning.last_strike_epoch)
      : null;

    if (distance === null || strikeEpoch === null || distance > threshold) return;

    const state = readJSON(STATE_KEY, {});
    const previousStrike = usable(state.last_lightning_epoch) ? Number(state.last_lightning_epoch) : 0;
    if (strikeEpoch <= previousStrike) return;

    state.last_lightning_epoch = strikeEpoch;
    writeJSON(STATE_KEY, state);

    if (!cooldownReady("lightning", 15 * 60 * 1000)) return;

    await showNotification(
      "Lightning near Parknacross",
      `Lightning detected approximately ${Math.round(distance)} km away.`,
      "parknacross-lightning"
    );
  }

  function refreshUI() {
    refreshSaveStatus();
    const settings = loadSettings();
    const ids = {
      alertRainStart: settings.rainStart,
      alertGust: settings.gust,
      alertFrost: settings.frost,
      alertHeavyRain: settings.heavyRain
    };
    for (const [id, checked] of Object.entries(ids)) {
      const element = document.getElementById(id);
      if (element) element.checked = Boolean(checked);
    }
    for (const id of [...Object.keys(ids), "alertLightningDistance", "alertGustThreshold", "alertRainThreshold", "alertTemperatureThreshold", "alertQuietStart", "alertQuietEnd", "alertQuietEnabled"]) {
      const element = document.getElementById(id);
      if (element) element.disabled = settingsRestorePending;
    }
    const lightning = document.getElementById("alertLightningDistance");
    if (lightning) lightning.value = String(settings.lightningKm || 0);

    for(const [id,key] of Object.entries({alertGustThreshold:"gustKmh",alertRainThreshold:"heavyRainRate",alertTemperatureThreshold:"freezingC",alertQuietStart:"quietStart",alertQuietEnd:"quietEnd"})){const node=document.getElementById(id);if(node)node.value=String(settings[key]);}const quiet=document.getElementById("alertQuietEnabled");if(quiet)quiet.checked=settings.quietEnabled;
    const status = document.getElementById("alertsPermission");
    if (status) status.textContent = settingsRestorePending ? "Restoring notification choices…" : statusText(settings);

    const button = document.getElementById("alertsEnableButton");
    if (button) {
      if (settingsRestorePending || enableActionPending) {
        renderedAction = null;
        button.disabled = true;
        button.textContent = enableActionPending ? "Saving notification choice…" : "Restoring notification settings…";
      } else {
        button.disabled = false;
        const selected = settings.enabled===true;
        renderedAction = selected ? (canNotify() ? "disable" : "permission") : "enable";
        button.textContent = selected ? (canNotify() ? "Turn off notifications" : "Check notification permission") : "Enable notifications";
        button.setAttribute("aria-pressed", String(selected));
      }
    }
  }

  function bindUI() {
    const button = document.getElementById("alertsEnableButton");
    button?.addEventListener("click", async () => {
      if (settingsRestorePending || enableActionPending || button.disabled) return;
      if (!("Notification" in window)) { refreshUI(); return; }
      // Act on the label the visitor actually saw, not a preference that
      // changed in another tab or during asynchronous backup restoration.
      const action = renderedAction;
      if (!action) return;
      enableActionPending = true;
      refreshUI();
      try {
        if (action === "disable") {
          if (!loadSettings().enabled || !canNotify()) return;
          if (typeof window.confirm !== "function" || !window.confirm("Turn off weather notifications on this device, including background alerts?")) return;
          saveSettings({ enabled: false, explicitlyDisabled: true });
        } else {
          let permission = Notification.permission;
          if (permission === "default") permission = await Notification.requestPermission();
          if (permission === "granted") {
            saveSettings({ enabled: true, explicitlyDisabled: false });
            try { Promise.resolve(window.PWNotificationStorage?.requestPersistence?.()??navigator.storage?.persist?.()).catch(() => {}); } catch (_) {}
          }
        }
        // Keep the control locked until backup writes settle.
        await window.PWNotificationStorage?.flush?.();
      } finally { enableActionPending = false; refreshUI(); }
    });

    document.getElementById('alertsRequestPersistence')?.addEventListener('click',()=>{window.PWNotificationStorage?.requestPersistence?.().then(refreshSaveStatus,refreshSaveStatus);});
    const mapping = {
      alertRainStart: "rainStart",
      alertGust: "gust",
      alertFrost: "frost",
      alertHeavyRain: "heavyRain"
    };
    for (const [id, key] of Object.entries(mapping)) {
      document.getElementById(id)?.addEventListener("change", event => {
        if (settingsRestorePending) return;
        saveSettings({ [key]: Boolean(event.target.checked) });
      });
    }
    document.getElementById("alertLightningDistance")?.addEventListener("change", event => {
      if (settingsRestorePending) return;
      const requested = Number(event.target.value || 0);
      saveSettings({ lightningKm: LIGHTNING_DISTANCES.has(requested) ? requested : 0 });
    });

    for(const [id,key,lo,hi] of [["alertGustThreshold","gustKmh",20,100],["alertRainThreshold","heavyRainRate",2,50],["alertTemperatureThreshold","freezingC",-5,5],["alertQuietStart","quietStart",0,23],["alertQuietEnd","quietEnd",0,23]])document.getElementById(id)?.addEventListener("change",event=>{if(settingsRestorePending)return;const v=Number(event.target.value);if(Number.isFinite(v)&&event.target.value!=="")saveSettings({[key]:Math.max(lo,Math.min(hi,v))});refreshUI();});document.getElementById("alertQuietEnabled")?.addEventListener("change",event=>{if(settingsRestorePending)return;saveSettings({quietEnabled:event.target.checked});});
    // Never offer the off/enable toggle while the IndexedDB preference backup
    // is still being recovered after an app update.
    const stored = window.PWNotificationStorage;
    if (stored?.ready) {
      settingsRestorePending = true;
      refreshUI();
      const restored = () => { settingsRestorePending = false; refreshUI(); };
      stored.ready.then(()=>{restored();verifyBackupsAfterSave();}, restored);
    } else refreshUI();
  }

  window.PWAlerts = {
    loadSettings,
    hasSavedSettings: () => unsavedSettings !== null || readJSON(SETTINGS_KEY, null) !== null,
    saveSettings,
    restoreBackgroundOptIn,
    evaluateCurrent,
    evaluateLightning,
    refreshUI
  };

  // Controls already exist when this script loads at the end of Station.
  if (document.getElementById("alertsEnableButton")) bindUI();
  else document.addEventListener("DOMContentLoaded", bindUI);
  window.addEventListener?.("pageshow", recheckOnResume);
   window.addEventListener?.("focus", recheckOnResume);
   document.addEventListener?.("visibilitychange",()=>{if(!document.hidden)recheckOnResume();});
  window.addEventListener?.("parknacross:notification-storage-ready", refreshUI);
  window.addEventListener?.("parknacross:notification-storage-checked", refreshUI);
  window.addEventListener?.("storage", event => {
    if (event.key === SETTINGS_KEY || event.key === "parknacross:background-alerts:v1" || event.key === null) refreshUI();
  });
})();
