#!/usr/bin/env python3
"""Once-daily public environmental observations; never store user survey data."""
import csv
import argparse
import re
import datetime as dt
import json
import math
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import concurrent.futures

API = "https://parknacross-weather.dave-s-carter.workers.dev"
ALT_API = "https://api.parknacrossweather.ie"
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "environment-archive"
UTC = dt.timezone.utc
DUBLIN = ZoneInfo("Europe/Dublin")

def number(v, lo=0, hi=10000):
    return float(v) if isinstance(v, (int,float)) and not isinstance(v,bool) and math.isfinite(v) and lo<=v<=hi else None

def stamp(value):
    try:
        t=dt.datetime.fromisoformat(str(value).replace("Z","+00:00"))
        return t.astimezone(UTC) if t.tzinfo else None
    except (ValueError,TypeError):
        return None

def read(url, is_json=True):
    try:
        req=Request(url,headers={"Accept":"application/json" if is_json else "text/csv","User-Agent":"Parknacross-EnvironmentalArchive/1.0"})
        with urlopen(req, timeout=20) as res:
            data=res.read(1000001)
        if len(data)>1000000:
            raise ValueError("Response too large")
        d=json.loads(data) if is_json else data.decode("utf-8-sig")
        if is_json and (not isinstance(d,dict) or d.get("error")):
            raise ValueError("Invalid response")
        return d
    except Exception as e:
        print(f"Source unavailable: {url}: {type(e).__name__}")
        return None

def daily_payload(days=10):
    for base in (API, ALT_API):
        d=read(base+f"/daily?days={days}")
        if isinstance(d,dict) and isinstance(d.get("days"),list) and d["days"]:
            return d,base
    return None,None

def opw_time(value):
    raw=str(value or "").strip()
    if not raw:return None
    t=stamp(raw)
    if t:return t
    raw=re.sub(r"\s*(?:UTC|Z)$","",raw,flags=re.I).strip().replace("T"," ")
    for fmt in ("%Y-%m-%d %H:%M:%S","%Y-%m-%d %H:%M","%d/%m/%Y %H:%M:%S","%d/%m/%Y %H:%M","%Y/%m/%d %H:%M:%S","%Y/%m/%d %H:%M"):
        try:return dt.datetime.strptime(raw,fmt).replace(tzinfo=UTC)
        except ValueError:pass
    return None

def gauge(d, now):
    if not isinstance(d,dict) or d.get("station_id")!=11061:
        return {"status":"unavailable"}
    t=stamp(d.get("observed_at"))
    v=number(d.get("water_level_m"),-10,30)
    valid=t and -120<=(now-t).total_seconds()<=5400 and v is not None and d.get("status")=="ok"
    return {"status":"observed" if valid else "unavailable", "observed_at":t.isoformat() if t else None,
            "water_level_m":v if valid else None,"datum":"local staff gauge zero","source":"OPW Cahore Pier 11061"}

def boleany(text, now):
    rows=[]
    for row in csv.reader((text or "").splitlines()):
        if len(row)<2: continue
        t=opw_time(row[0])
        try: v=number(float(row[1]),-10,30)
        except ValueError: continue
        if t and v is not None and -120<=(now-t).total_seconds()<=5400:rows.append((t,v))
    if not rows:return {"status":"unavailable","source":"OPW Boleany 11001"}
    t,v=max(rows)
    return {"status":"observed","observed_at":t.isoformat(),"water_level_m":v,"datum":"local staff gauge zero","source":"OPW Boleany 11001"}

def boleany_geo(d, now):
    if not isinstance(d,dict) or not isinstance(d.get("features"),list):return None
    for f in d["features"]:
        if not isinstance(f,dict):continue
        p=f.get("properties") or {}
        if str(p.get("station_ref","")).lstrip("0")!="11001" or str(p.get("sensor_ref","")).zfill(4)!="0001":continue
        t=opw_time(p.get("datetime"))
        try:v=number(float(p["value"]),-10,30)
        except (ValueError,TypeError,KeyError):continue
        if t and v is not None and -120<=(now-t).total_seconds()<=5400:
            return {"status":"observed","observed_at":t.isoformat(),"water_level_m":v,"datum":"local staff gauge zero","source":"OPW Boleany 11001 latest GeoJSON"}
    return None

def warning(d, now):
    t=stamp(d.get("checked_at")) if isinstance(d,dict) else None
    if not t or not -90<=(now-t).total_seconds()<=900 or d.get("county")!="Wexford" or not isinstance(d.get("warnings"),list):
        return {"status":"unavailable"}
    # EI30 is the documented Wexford FIPS county feed. Keep source and scope
    # explicit; unknown sources must not imply a local all-clear.
    source=d.get("source")
    if source not in ("https://www.met.ie/Open_Data/json/warning_EI30.json","https://www.met.ie/warnings-today.html"):
        return {"status":"unavailable","reason":"Unverified warning source"}
    items=[]
    for w in d["warnings"][:50]:
        if not isinstance(w,dict):continue
        items.append({k:str(w.get(k) or "")[:300] for k in ("type","level","onset","expires","headline")})
    return {"status":"feed_observed","checked_at":t.isoformat(),"items":items,
            "source":source,"scope":"Wexford-specific EI30 county feed" if "warning_EI30" in source else "Official bulletin filtered for Wexford/Leinster/nationwide"}

def build_record(now, daily, rain, cahore, river, warnings, daily_source=None):
    today=now.astimezone(DUBLIN).date()
    yesterday=today-dt.timedelta(days=1)
    days={}
    counts={}
    for x in (daily or {}).get("days",[]):
        if not isinstance(x,dict):continue
        try: day=dt.date.fromisoformat(x.get("day",""))
        except (ValueError,TypeError):continue
        v=number(x.get("rain_mm"))
        if day<today and number(x.get("sample_count"),1,100000) is not None and v is not None:
            days[day]=v;counts[day]=int(x["sample_count"])
    prior=[yesterday-dt.timedelta(days=i) for i in range(1,8)]
    antecedent=[days[d] for d in prior if d in days]
    events=[]
    for x in (rain or {}).get("events",[]):
        if not isinstance(x,dict):continue
        a,b=stamp(x.get("start_at")),stamp(x.get("end_at"))
        total,peak,duration=number(x.get("total_mm")),number(x.get("peak_rate_mm_h"),0,1000),number(x.get("duration_minutes"),1,100000)
        if not a or not b or a>b or b>now+dt.timedelta(minutes=2) or total is None or peak is None or duration is None:continue
        if total<10 and peak<10:continue
        events.append({"start_at":a.isoformat(),"end_at":b.isoformat(),"total_mm":total,"peak_rate_mm_h":peak,"duration_minutes":duration,"active":x.get("active") is True})
    return {"version":1,"sampled_at":now.isoformat(),"station_day":yesterday.isoformat(),
            "daily_rain_mm":days.get(yesterday),"daily_sample_count":counts.get(yesterday),"daily_coverage_note":"Sample count verifies observations exist, not continuous civil-day coverage.","daily_status":"observed" if yesterday in days else "unavailable","daily_source":daily_source,"antecedent_7_completed_days_mm":sum(antecedent) if len(antecedent)==7 else None,
            "antecedent_days_with_data":len(antecedent),"rain_events_status":"available" if isinstance(rain,dict) and isinstance(rain.get("events"),list) else "unavailable",
            "rain_events":events[:20],"event_filter":"total >= 10 mm or peak rate >= 10 mm/h; research only; overlapping 2-day windows; not exhaustive",
            "cahore":gauge(cahore,now),"boleany":boleany(river,now),"warnings":warning(warnings,now),
            "limitations":"Once-daily snapshot. Gauge values have different timestamps and datums; not event peaks. Rainfall totals are provisional and gaps may exist. No verified flooding inferred."}

def merge_missing(old,new):
    """Preserve first successful values, including their actual observation times.
    A later same-day gauge observation is a recovery, not an earlier sample.
    """
    if old.get("station_day")!=new.get("station_day"):return old
    if old.get("daily_status")!="observed" and new.get("daily_status")=="observed":
        for key in ("daily_rain_mm","daily_status","daily_source","daily_sample_count","daily_coverage_note"):old[key]=new.get(key)
        old["rainfall_recovered_at"]=new["sampled_at"]
    if old.get("antecedent_7_completed_days_mm") is None and new.get("antecedent_7_completed_days_mm") is not None:
        for key in ("antecedent_7_completed_days_mm","antecedent_days_with_data"):old[key]=new[key]
        old["rainfall_recovered_at"]=new["sampled_at"]
    for key in ("cahore","boleany","warnings"):
        success="feed_observed" if key=="warnings" else "observed"
        if (old.get(key) or {}).get("status")!=success and (new.get(key) or {}).get("status")==success:
            old[key]={**new[key],"recovered_at":new["sampled_at"]}
    if old.get("rain_events_status")!="available" and new.get("rain_events_status")=="available":
        old["rain_events_status"]="available";old["rain_events"]=new["rain_events"]
        old["rain_events_recovered_at"]=new["sampled_at"]
    return old

def complete(record):
    return record.get("daily_status")=="observed" and record.get("antecedent_days_with_data")==7 and record.get("rain_events_status")=="available" and all((record.get(k) or {}).get("status")=="observed" for k in ("cahore","boleany")) and (record.get("warnings") or {}).get("status")=="feed_observed"

def write_index():
    index=sorted((p.name for p in OUT.glob("????-??-??.json")),reverse=True)
    (OUT/"index.json").write_text(json.dumps({"version":1,"records":index},indent=2)+"\n",encoding="utf-8")

def recover_rain(daily, source, now):
    paths=sorted(OUT.glob("????-??-??.json"))
    if not paths or daily is None:return
    today=now.astimezone(DUBLIN).date()
    first=max(dt.date.fromisoformat(paths[0].stem),today-dt.timedelta(days=45))
    for day in (first+dt.timedelta(days=i) for i in range((today-first).days)):
        path=OUT/(day.isoformat()+".json")
        target=dt.datetime.combine(day,dt.time(12),DUBLIN).astimezone(UTC)
        recovered=build_record(target,daily,None,None,None,None,source)
        if path.exists():
            old=json.loads(path.read_text())
            if old.get("station_day")!=recovered["station_day"]:continue
            changed=False
            for key in ("daily_rain_mm","antecedent_7_completed_days_mm"):
                if old.get(key) is None and recovered.get(key) is not None:
                    old[key]=recovered[key];changed=True
            if recovered.get("daily_sample_count") is not None and old.get("daily_sample_count") is None and old.get("daily_rain_mm")==recovered.get("daily_rain_mm"):
                old["daily_sample_count"]=recovered["daily_sample_count"];old["daily_coverage_note"]=recovered["daily_coverage_note"];old["rainfall_coverage_checked_at"]=now.isoformat()
                path.write_text(json.dumps(old,indent=2,allow_nan=False)+"\n")
            if changed:
                old["daily_status"]="observed" if old.get("daily_rain_mm") is not None else "unavailable"
                old["antecedent_days_with_data"]=max(old.get("antecedent_days_with_data",0),recovered["antecedent_days_with_data"])
                old["rainfall_recovered_at"]=now.isoformat()
                old["daily_source"]=old.get("daily_source") or source
                path.write_text(json.dumps(old,indent=2,allow_nan=False)+"\n")
        elif recovered["daily_status"]=="observed":
            # 'sampled_at' is the actual recovery time, not an invented historic measurement.
            recovered["sampled_at"]=now.isoformat()
            recovered["archive_day"]=day.isoformat()
            recovered["record_kind"]="recovered_rainfall_only"
            recovered["rainfall_recovered_at"]=now.isoformat()
            recovered["limitations"]="Recovered from station daily archive after the original snapshot was missed. No contemporaneous gauge, warning or event observation was recovered."
            path.write_text(json.dumps(recovered,indent=2,allow_nan=False)+"\n")
            print("Recovered historical rainfall only:",day,"rainfall day",recovered["station_day"])
    write_index()

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--repair-rain",action="store_true",help="Fill missing recent historical rainfall only; never replace original gauge observations.")
    args=parser.parse_args()
    now=dt.datetime.now(UTC)
    date=now.astimezone(DUBLIN).date().isoformat()
    dest=OUT/(date+".json")
    if args.repair_rain:
        daily,source=daily_payload(60)
        if daily is None:
            print("Historical daily feed unavailable; records unchanged.")
            return
        recover_rain(daily,source,now)
        return
    old=json.loads(dest.read_text()) if dest.exists() else None
    if old and complete(old):
        print("Today's snapshot is complete; no repeated polling.")
        return
    urls=[(API+"/rain-events?days=2",True),
          (API+"/marine/cahore-water-level",True),
          ("https://waterlevel.ie/data/day/11001_0001.csv?"+str(int(now.timestamp())//900),False),
          (API+"/met/warnings",True)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        results=list(pool.map(lambda x:read(*x),urls))
    daily,source=daily_payload()
    record=build_record(now,daily,*results,daily_source=source)
    if record["boleany"]["status"]!="observed":
        fallback=read("https://waterlevel.ie/geojson/latest/?"+str(int(now.timestamp())//900))
        record["boleany"]=boleany_geo(fallback,now) or record["boleany"]
    if old:record=merge_missing(old,record)
    OUT.mkdir(exist_ok=True)
    dest.write_text(json.dumps(record,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    write_index()
    print("Recorded public environmental snapshot",date,"complete:",complete(record))

if __name__=="__main__":main()
