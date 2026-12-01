#!/usr/bin/env python3
"""Once-daily public environmental observations; never store user survey data."""
import csv
import datetime as dt
import json
import math
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import concurrent.futures

API = "https://parknacross-weather.dave-s-carter.workers.dev"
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
        t=None
        for fmt in ("%Y-%m-%d %H:%M:%S","%Y-%m-%d %H:%M","%d/%m/%Y %H:%M:%S","%d/%m/%Y %H:%M","%Y/%m/%d %H:%M:%S"):
            try: t=dt.datetime.strptime(row[0].strip(),fmt).replace(tzinfo=UTC);break
            except ValueError: pass
        try: v=number(float(row[1]),-10,30)
        except ValueError: continue
        if t and v is not None and -120<=(now-t).total_seconds()<=5400:rows.append((t,v))
    if not rows:return {"status":"unavailable","source":"OPW Boleany 11001"}
    t,v=max(rows)
    return {"status":"observed","observed_at":t.isoformat(),"water_level_m":v,"datum":"local staff gauge zero","source":"OPW Boleany 11001"}

def warning(d, now):
    t=stamp(d.get("checked_at")) if isinstance(d,dict) else None
    if not t or not -90<=(now-t).total_seconds()<=900 or d.get("county")!="Wexford" or not isinstance(d.get("warnings"),list):
        return {"status":"unavailable"}
    # This Worker response is a county-labelled feed, not independently
    # county-filtered. Preserve the source and do not infer local all-clear.
    items=[]
    for w in d["warnings"][:50]:
        if not isinstance(w,dict):continue
        items.append({k:str(w.get(k) or "")[:300] for k in ("type","level","onset","expires","headline")})
    return {"status":"feed_observed","checked_at":t.isoformat(),"items":items,
            "scope":"Worker warning feed labelled Wexford; geographic applicability not independently verified"}

def build_record(now, daily, rain, cahore, river, warnings):
    today=now.astimezone(DUBLIN).date()
    yesterday=today-dt.timedelta(days=1)
    days={}
    for x in (daily or {}).get("days",[]):
        if not isinstance(x,dict):continue
        try: day=dt.date.fromisoformat(x.get("day",""))
        except (ValueError,TypeError):continue
        v=number(x.get("rain_mm"))
        if day<today and number(x.get("sample_count"),1,100000) is not None and v is not None:days[day]=v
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
            "daily_rain_mm":days.get(yesterday),"antecedent_7_completed_days_mm":sum(antecedent) if len(antecedent)==7 else None,
            "antecedent_days_with_data":len(antecedent),"rain_events_status":"available" if isinstance(rain,dict) and isinstance(rain.get("events"),list) else "unavailable",
            "rain_events":events[:20],"event_filter":"total >= 10 mm or peak rate >= 10 mm/h; research only; overlapping 2-day windows; not exhaustive",
            "cahore":gauge(cahore,now),"boleany":boleany(river,now),"warnings":warning(warnings,now),
            "limitations":"Once-daily snapshot. Gauge values have different timestamps and datums; not event peaks. Rainfall totals are provisional and gaps may exist. No verified flooding inferred."}

def main():
    now=dt.datetime.now(UTC)
    date=now.astimezone(DUBLIN).date().isoformat()
    dest=OUT/(date+".json")
    if dest.exists():
        print("Today's record already exists; no repeated polling.")
        return
    urls=[(API+"/daily?days=10",True),(API+"/rain-events?days=2",True),
          (API+"/marine/cahore-water-level",True),
          ("https://waterlevel.ie/data/day/11001_0001.csv?"+str(int(now.timestamp())//900),False),
          (API+"/met/warnings",True)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        results=list(pool.map(lambda x:read(*x),urls))
    record=build_record(now,*results)
    OUT.mkdir(exist_ok=True)
    dest.write_text(json.dumps(record,indent=2,allow_nan=False)+"\n",encoding="utf-8")
    index=sorted((p.name for p in OUT.glob("????-??-??.json")),reverse=True)
    (OUT/"index.json").write_text(json.dumps({"version":1,"records":index},indent=2)+"\n",encoding="utf-8")
    print("Recorded public environmental snapshot",date)

if __name__=="__main__":main()
