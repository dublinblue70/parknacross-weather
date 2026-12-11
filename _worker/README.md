# Cloudflare Worker deployment

`_worker/worker.mjs` is the designated Cloudflare Worker deployment source. Its source contains changes newer than the original 38.4.240 rain-gauge release; the public website currently declares release 38.4.250. **Website and Worker versions are independent**, and source changes do not prove that either has been deployed. Deploy the complete Worker only when its changes are required, preserving all existing bindings, secrets and scheduled triggers. No credential values belong in this repository.

The repository-root `worker.mjs` is an **archived snapshot**, not the live deployment source. Never paste that root-level file into Cloudflare. The single designated source is `_worker/worker.mjs`; historical copies under `history/` are reference-only and excluded from GitHub Pages.

After deployment, verify `/health`, current readings, Wexford warnings and the admin compatibility check. Warning failure must display unavailable, never an unverified all-clear.

Version 38.4.95 adds bounded per-instance throttles for photo writes and failed admin authentication (30 per minute per trusted Cloudflare client IP). These complement, rather than replace, global Cloudflare edge rate limits. Successful authentication remains available even after failed attempts. No new bindings or secrets are required. Verify the account edge configuration separately.

Version 38.4.95 removes per-observation calendar formatting from coverage and rain events, adds hourly outdoor guidance, and supports encrypted opt-in Web Push via the existing D1 binding and scheduled trigger. No new bindings, secrets or third-party service account are required. A private VAPID signing key is created once in the existing metadata table. Background subscriptions are stored separately and managed by anonymous device tokens. Deploy this Worker before enabling background alerts and the outdoor outlook. Check /coverage?days=371 and /rain-events?days=30 after deployment.


Version 38.4.237 improves the daily Facebook and X post recovery path. The scheduled Worker retries during the morning window, then every 30 minutes while either platform remains unconfirmed. It uses a fresh same-day weather observation when the 07:30 observation is too old, shows the last attempt in admin diagnostics, and adds an authenticated “Retry missing posts now” control. Successful platforms remain protected by per-network day markers. No new bindings or secrets are required. Deploy `_worker/worker.mjs` in Cloudflare as well as the GitHub Pages website; a Pages deployment alone does not activate the publishing fix.


Version 38.4.237 streams CSV downloads in bounded D1 pages instead of loading and reversing the full result set in Worker memory. This avoids resource exhaustion on 90-day and 365-day downloads. Large and custom-range exports bypass edge-cache cloning; 7- and 30-day fixed-window downloads keep their existing cache. No new bindings or secrets are required. Deploy `_worker/worker.mjs` in Cloudflare to activate the export fix; a GitHub Pages deployment alone does not update the Worker.

## WH40H primary rainfall update — 3 November 2026 (38.4.240)

The Ecowitt WH40H is installed and selected as **Traditional rain gauge** in the GW3001/Ecowitt rain priority setting. New direct gateway uploads use the traditional `rainratein` / `dailyrainin` fields; Ecowitt cloud sync uses `rainfall.rain_rate` and `rainfall.daily`. WS90 piezo fields are intentionally **not a fallback** for current rain, so a missing WH40H feed becomes unavailable rather than silently changing sensor.

**Deployment required:** GitHub Pages publishing only updates webpages. In Cloudflare Workers, replace the current script with the complete `_worker/worker.mjs`, retain existing secrets, D1 bindings and scheduled triggers, then Deploy. Verify the admin compatibility check reports Worker **38.4.240** and **WH40H primary rain source: supported**. These flags confirm the code is deployed, not physical sensor health; additionally verify a fresh `/current` rainfall reading and Ecowitt traditional rainfall values.

The archive is intentionally not rewritten: older rainfall readings retain their original instrument provenance. Daily values for **3 November 2026**, the changeover day, may span both gauges. Never treat the change as an automatic calibration of historical rainfall.

## PWSWeather HTTPS relay — v38.4.241

The Worker now posts each new scheduled Ecowitt observation to PWSWeather's HTTPS `/api/v1/submitwx` endpoint. It converts Celsius, km/h, hPa and millimetres to the imperial fields PWSWeather expects. Only a PWSWeather `success` response records that observation as sent; failures are logged and retried on the next scheduled sync.

Before deploying, add the new station API key to the Cloudflare Worker as the secret binding `PWSWEATHER_API_KEY`. The PWSWeather station ID is `PARKNACROSSWX` in the source. Keep the secret out of the repository. Then deploy the complete `_worker/worker.mjs` script, preserving existing D1 bindings, secrets and scheduled triggers. Check the Worker logs for `PWSWeather accepted observation`, then check the PWSWeather Observations and Logs tabs.


## Release verification — 6 November 2026

The public homepage, System Status and Admin pages include a `parknacross-site-version` meta tag. `public-monitor.mjs` compares each served tag with `package.json` during scheduled checks and successful Pages-deployment follow-ups. Version mismatch is a publishing or cache problem, **not** evidence the weather gateway has stopped uploading.

Release procedure:
1. Confirm GitHub Actions **Website release checks** passed, including Node regressions and Playwright browsers.
2. Confirm GitHub Pages completed its publish; then inspect homepage, System Status and Admin HTML for the release marker matching `package.json`.
3. Confirm the PWA reports the new cache version. Use normal refresh first; avoid clearing visitor notification preferences.
4. Check the live Worker `/health`, `/current`, `/soil-status`, `/marine/sea-temperature`, `/site-capabilities`, and `/rain-summary` as independent services.
5. Compare WH40H daily rainfall at the same Irish timestamp in current and archived observations; the scheduled monitor verifies that a later live total does not fall below a same-day archived total.
6. Check real external deliveries independently: PWSWeather's rendered observations and CWOP FindU reception are **not** guaranteed by a successful Worker transmit.
7. Verify degraded/offline and recovered states on a mobile PWA, including preserved notifications and cached-observation timestamps.
8. Record the GitHub website commit SHA, Worker deployment SHA, actual deployment times and GitHub Actions run URL in the release notes. Never infer live Worker deployment from GitHub Pages success.

Do not claim production sign-off until both the website and Worker telemetry (if changed) have been checked.

## WH52 first-valid archive baseline — Worker source 38.4.244

The dashboard uses `GET /soil-baseline` to determine the start of the 14-day monitoring baseline from the **earliest valid saved WH52 moisture and root-zone temperature observation**. The endpoint uses a one-hour edge cache so repeated visitors do not rescan D1. If this endpoint is missing, the dashboard explicitly displays **Baseline not verified** rather than silently using the installation date.

**This source change needs a separate Cloudflare Worker deployment.** GitHub Pages automatically publishing the dashboard does not install the new Worker route. Preserve the existing D1 binding, scheduler, secrets, Ecowitt custom upload URL and CWOP/PWSWeather integrations. Validate `/soil-baseline` after deployment and ensure `first_valid_soil_epoch` is a valid archive timestamp. Do not infer the sensor installation date from it, and do not rewrite the older archive.

## Cahore Pier water-level observations — 13 November 2026

The Sea & Swim page now provides OPW station **11061**, sensor **0001** (Cahore Pier), through `GET /marine/cahore-water-level`. The Worker fetches OPW's pre-generated one-day CSV, caches responses for 15 minutes and uses a matching 15-minute upstream cache-buster. This avoids poll-on-visit traffic and meets OPW's request not to poll more frequently than every 15 minutes. Observations older than 90 minutes are **not** shown as current; missing and invalid data show unavailable. The 24-hour graph displays measured readings and rising/falling trend only when the most recent measurement is current.

These are heights above the **local staff-gauge zero**, NOT chart datum or Malin OD heights, and cannot be directly compared with Arklow's predicted tide heights. The website includes the required CC BY 4.0 attribution and OPW disclaimer link.

**Separate deployment required:** the GitHub Pages change alone cannot activate the new API. Replace the Cloudflare Worker with the complete designated `_worker/worker.mjs` source, retaining existing bindings, secrets, schedules, rain integration and all other endpoints. Afterwards verify `/marine/cahore-water-level` returns `status: ok` only with a recent `observed_at`, `water_level_m`, and `readings`; test stale/unavailable UI without asserting a misleading 'live' value. OPW asks automated users as a courtesy to notify waterlevel@opw.ie of the access, server IP and site URL.

## Ardamine paired rainfall model verification — 16 November 2026

This release adds an independent, persistent forecast skill record for **Met Éireann vs Open-Meteo** at Parknacross. It does **not** change the rainfall data source, current rain display, web push subscriptions, or weather forecast model selection.

- **Deployment:** Install the complete updated `_worker/worker.mjs` in Cloudflare Workers. GitHub Pages publishing does not deploy this Worker. Preserve the existing D1 `DB` binding, secrets, custom GW3001 input route, cron schedule and other integrations. No new credentials or bindings are needed.
- **New public endpoint:** `GET /forecast-accuracy`. Before the updated Worker is deployed the accuracy page displays an unavailable/awaiting message; this is expected and **not** evidence that the tracker is running.
- **Capture:** Existing scheduled Worker cron attempts fixed local 06:00–18:00 and 18:00–06:00 windows, taking the first complete Met Éireann and Open-Meteo hourly precipitation forecasts between **05:15–05:55** and **17:15–17:55** Irish local time, respectively. Both predictions are saved before the weather window begins, individually and immutably.
- **Observation:** The Worker compares each prediction with the dedicated **WH40H traditional rain gauge** from the existing D1 archive, not the WS90 piezo sensor. An observation must have rain counter samples within 15 minutes of both endpoints and no interval greater than 30 minutes. Same-day counter resets, implausible jumps, missing boundary samples and other incomplete histories are **not scored**; a 36-hour repair grace period permits later GW3001/Ecowitt archive backfill.
- **Accuracy:** Only periods with both saved forecasts and the same quality-checked gauge total count toward a head-to-head comparison. The dashboard shows 30-day paired sample count and mean absolute error (mm), and identifies a leader only after at least ten paired periods with a meaningful difference. The report is observational and never silently rewrites or retroactively adjusts public forecasts.
- **DST:** Period bounds use `Europe/Dublin`, including 11- and 13-hour nights when the clocks change.
- **Storage:** New D1 table `weather_rain_forecast_accuracy_v1` is created through the existing `ensureSchema` path; the existing `forecast_snapshots_v2` daily verification history remains unchanged. Before deployment, **no** new paired observations exist, and past comparisons cannot be backfilled with genuine pre-event forecasts.
- **Website:** `forecast-accuracy.html` and `forecast-accuracy.js`, linked below the homepage Ardamine forecast. A new service-worker cache revision includes these as optional assets but **does not clear browser settings or push subscriptions**.

**Verification after Cloudflare deployment:** Confirm `/forecast-accuracy` returns `available:true` and initially `paired_periods_30d:0`. Verify a captured forecast after the next local 05:15 or 17:15 scheduled period (via the pending count or D1 rows), then check that the period is scored only after its endpoint and an additional hour. For operational monitoring, use `SELECT * FROM weather_rain_forecast_accuracy_v1 ORDER BY target_start DESC LIMIT 8` in the D1 console. Never claim live deployment from a GitHub commit alone.


## Additional weather networks — 27 November 2026

The public directory lists four planned integrations separately from the nine existing station links. **None is confirmed live yet.** The GW3001 customized upload must remain pointed at Parknacross, not at a new network.

- **Ireland Weather Network (IEWN):** The updated Worker adds a read-only `GET /realtime.txt` Cumulus-format compatibility feed. It uses Irish local time, the existing primary traditional rain gauge, and a 15-minute freshness limit. Unknown fields use `-`, rather than falsely reporting zero or exposing indoor observations. Submit https://irelandweather.eu/Join.php with the station website https://parknacrossweather.ie/ and the deployed Worker URL ending in /realtime.txt. Explain that this is a custom Cumulus-format exporter, not a Cumulus installation; obtain operator confirmation that the missing-value format is accepted.
- **OpenWeatherMap:** Register in https://home.openweathermap.org/ and use its Stations 3.0 API (https://openweathermap.org/api/stations) to create the station with the confirmed coordinates and altitude. Store the generated internal station ID in `OPENWEATHER_STATION_ID` and the API key as a Cloudflare secret `OPENWEATHER_API_KEY`. The new scheduled relay uses the documented JSON measurements array, m/s wind, hPa pressure and rolling hourly rain in mm. HTTP 204 is accepted, not evidence of public station visibility.
- **VWeatherStation:** Create Parknacross Weather at https://vweatherstation.com/pws/connect/. Store the issued ID and key in Cloudflare bindings `VWEATHER_STATION_ID` and `VWEATHER_STATION_KEY` (key as a secret). Do not change the gateway customized server. The Worker uses the documented Weather Underground-style parameters with WH40H rainfall and attempts HTTPS only; confirm that the upload host supports HTTPS before activation. It never falls back to plaintext HTTP. An exact success response is accepted, not evidence of public display.
- **Windfinder:** Request station onboarding from info@windfinder.com and ask for the currently supported upload endpoint, protocol/units, credentials and public station URL. The old online registration URL is unavailable; do not guess an upload endpoint or send secrets to an unverified host. No Windfinder sender is enabled in this release.

Deployment: replace the complete designated Worker source in Cloudflare, retaining all existing bindings and cron triggers. Check /health and /current first, then /realtime.txt and /additional-networks-status. Relays are skipped until both credentials are configured. They send only fresh data from the existing scheduled observation path, never manufacture missing rainfall, and record provider acknowledgements without exposing credentials. Verify the external observation page or authenticated measurement retrieval before promoting a planned card to the main station directory. No notification settings or push subscription routes have been changed.

## Klima Weather (optional relay)

Parknacross is registered as public station `wxincwcskcg3`. In Cloudflare, add a **secret** named `KLIMA_UPLOAD_PATH` with the exact current path copied from Klima's Ecowitt connection settings (only the /api/eco/… path, never commit it). The relay is disabled without a valid path. Deploy the complete designated Worker source, preserving all bindings, cron triggers and the GW3001 configuration. The relay uses HTTPS POST form data by default, outdoor fields only, with the original traditional rain fields and no gateway credentials, indoor readings or piezo substitutions. Klima support confirmed HTTPS and the form contract on 11 December 2026; live acceptance still requires verification. HTTPS is mandatory and there is no HTTP fallback. A 2xx is only an acknowledgement, not evidence that observations are displayed. Check /health and /current, then /additional-networks-status (klima.configured, last_attempt). Check actual values in Klima against the station, confirm the public station URL before adding it to the connected Other Networks list. Remove the secret to disable without affecting existing relays. No notification or archive changes are required.

**TLS diagnostics (9 December 2026):** A deployed Worker returned HTTP 526 from the Klima ingest host. This means certificate validation failed somewhere on the HTTPS request path; it does not prove a bad upload key. HTTP 525 and 526 now have specific reason codes. System Status also interprets the older generic status containing these HTTP codes. Ask Klima for a valid HTTPS Ecowitt endpoint or certificate fix. Keep the existing secret private and do not disable certificate validation. The feed remains unverified until accepted uploads and station readings agree.

**HTTPS-only mode (11 December 2026):** The temporary HTTP opt-in is retired. The relay always posts to `https://ingest.klimaweather.app` with the private `/api/eco/…` path, never follows redirects, and never downgrades to HTTP. Remove the obsolete `KLIMA_ALLOW_HTTP` binding or set it to `false`. The previous deployed Worker already supports HTTPS with this setting disabled, so this is also the immediate configuration-only fix. Rotate the ingestion token in Klima if possible because the earlier HTTP mode sent the path unencrypted; update `KLIMA_UPLOAD_PATH` with the replacement path as a Cloudflare secret.

**HTTP setting diagnostics:** `klima.http_setting` reports `retired` if the old opt-in is still true, or `disabled`, `missing`, `invalid`, or `unreadable` otherwise. Every value selects HTTPS. The public status never reports the raw setting or token.

**HTTP 400 diagnostics:** The relay still sends the same outdoor-only Ecowitt form; no device PASSKEY/MAC, indoor values or invented IDs. Standard examples include stationtype/model/PASSKEY, but Klima-specific requirements are unconfirmed. On relevant 4xx responses the Worker inspects up to 4096 bytes within the existing request deadline. Only a fixed error category, recognized field names, byte count and truncation flag are retained; raw response text is never persisted or logged. The public status lists outbound field names (never values) and sanitized error_details under klima.last_attempt. If the response is generic or unclassified, ask Klima for the precise ingestion contract. Do not infer mandatory fields from a generic 400.

**Checkpoint release (`20261209-klima-checkpoint-v2`):** `/additional-networks-status` exposes `klima.relay_version` from the executing code and `last_started` independently of `last_attempt`. Record the upload start before transmission, then persist HTTP status before reading any rejected body. Error inspection has a separate two-second best-effort deadline and remains limited to 4 KiB; the HTTP result survives a stalled or failed inspection. `body_pending` indicates the response checkpoint was saved before inspection finished. No new credentials, payload fields, or transport settings.

**PASSKEY compatibility trial (`20261209-klima-passkey-v3`):** On 9 December 2026 the provider returned HTTP 400 with a sanitized missing-required-field response mentioning PASSKEY and dateutc. The existing dateutc is standard UTC `YYYY-MM-DD HH:mm:ss` form encoded. Add a stable 32-character uppercase hexadecimal synthetic PASSKEY derived with domain-separated SHA-256 from the existing Klima private upload path. It is not the physical gateway's MAC/PASSKEY, does not authenticate the gateway, is sent solely to Klima, and is never logged or published as a value. The existing upload path already goes to Klima; the synthetic identifier will change if the path changes. No new settings, no change to the user's HTTP opt-in, no other payload changes. Klima's acceptance of a synthetic identifier is unconfirmed; if rejected, contact the provider rather than forward real credentials. Only 2xx is acknowledgement, not proof of display.

**HTTPS-only release (`20261211-klima-https-v4`):** Provider support confirms the real Klima ingestion token belongs in the URL path, not in PASSKEY; a synthetic PASSKEY is accepted. Send URL-encoded POST form data with PASSKEY, dateutc and outdoor metrics. HTTP 400 indicates an invalid payload (including missing PASSKEY/dateutc); HTTP 401 indicates missing/incorrect URL token. Deploy the designated Worker, keep the GW3001 and other integrations unchanged, verify the live status reports the new relay version and HTTPS, then check for a fresh 2xx acknowledgement and matching values in the Klima app. The older PASSKEY trial notes above are historical. If rejected, report only the HTTP status and `/api/eco/[REDACTED]` to support.
