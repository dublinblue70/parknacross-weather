#!/usr/bin/env python3
"""Collect public OPW station/sensor 0001 observations; preserve times and gaps.

Writes only to a separate data branch. The hourly collector is not an emergency
service; jobs may be delayed. No station credentials or private survey data.
"""
import argparse
import concurrent.futures
import csv
import datetime as dt
import importlib.util
import json
from pathlib import Path

spec=importlib.util.spec_from_file_location("archive",Path(__file__).with_name("archive-environment.py"))
a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
STATIONS={"11001":"Boleany","11061":"Cahore Pier"}
UTC=dt.timezone.utc

def csv_rows(text,now):
    rows={}
    for row in csv.reader((text or "").splitlines()):
        if len(row)<2:continue
        t=a.opw_time(row[0])
        try:v=a.number(float(row[1]),-10,30)
        except (ValueError,TypeError):continue
        if t and v is not None and now-dt.timedelta(days=2)<=t<=now+dt.timedelta(minutes=2):
            rows[t.isoformat()]={"observed_at":t.isoformat(),"water_level_m":v}
    return sorted(rows.values(),key=lambda x:x["observed_at"])

def geo_rows(data,station,now):
    if not isinstance(data,dict):return []
    rows=[]
    for f in data.get("features",[]):
        p=f.get("properties") if isinstance(f,dict) else None
        if not isinstance(p,dict) or str(p.get("station_ref","")).lstrip("0")!=station or str(p.get("sensor_ref","")).zfill(4)!="0001":continue
        t=a.opw_time(p.get("datetime"))
        try:v=a.number(float(p.get("value")),-10,30)
        except (ValueError,TypeError):continue
        if t and v is not None and now-dt.timedelta(days=2)<=t<=now+dt.timedelta(minutes=2):
            rows.append({"observed_at":t.isoformat(),"water_level_m":v})
    return rows

def fresh(rows,now):
    t=a.stamp(rows[-1]["observed_at"]) if rows else None
    return bool(t and -120<=(now-t).total_seconds()<=5400)

def merge(old,new,now):
    out={}
    for row in [*old,*new]:
        t=a.stamp(row.get("observed_at"))
        v=a.number(row.get("water_level_m"),-10,30)
        if t and v is not None and now-dt.timedelta(days=7)<=t<=now+dt.timedelta(minutes=2):
            out[t.isoformat()]={"observed_at":t.isoformat(),"water_level_m":v}
    return sorted(out.values(),key=lambda x:x["observed_at"])

def safe_read(path):
    try:return json.loads(path.read_text())
    except (OSError,ValueError):return {}

def write(path,payload):
    path.parent.mkdir(parents=True,exist_ok=True)
    data=json.dumps(payload,indent=2,allow_nan=False)+"\n"
    if not path.exists() or path.read_text()!=data:path.write_text(data)

def main():
    parser=argparse.ArgumentParser();parser.add_argument("--out",type=Path,required=True);args=parser.parse_args()
    now=dt.datetime.now(UTC);window=int(now.timestamp())//900
    out=args.out; prior=safe_read(out/"latest.json")
    def fetch(station):return (station,csv_rows(a.read(f"https://waterlevel.ie/data/day/{station}_0001.csv?{window}",False),now))
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:current=dict(ex.map(fetch,STATIONS))
    geo=a.read(f"https://waterlevel.ie/geojson/latest/?{window}") if any(not fresh(v,now) for v in current.values()) else None
    result={"version":1,"checked_at":now.isoformat(),"source":"OPW WaterLevel.ie scheduled server collection","datum":"Each station's local staff gauge zero; provisional, not validated","stations":{}}
    for station,name in STATIONS.items():
        new=current[station];src="station CSV" if new else "unavailable"
        if not fresh(new,now):
            g=geo_rows(geo,station,now)
            if g:
                new=merge(new,g,now);src="station CSV / latest GeoJSON" if current[station] else "latest GeoJSON"
        prev=prior.get("stations",{}).get(station,{})
        rows=merge(prev.get("readings",[]),new,now)
        status="observed" if fresh(new,now) else "delayed" if new else "unavailable"
        result["stations"][station]={"name":name,"station_id":int(station),"sensor_id":"0001","status":status,"retrieval_source":src,
            "last_success_at":now.isoformat() if new else prev.get("last_success_at"),"readings":rows}
        for day in sorted({r["observed_at"][:10] for r in new}):
            f=out/"days"/station/(day+".json")
            old=safe_read(f).get("readings",[])
            dayrows=[r for r in merge(old,new,now) if r["observed_at"][:10]==day]
            write(f,{"version":1,"station_id":int(station),"sensor_id":"0001","date_utc":day,"datum":"local staff gauge zero","readings":dayrows})
        print(station,name,status,"new observations",len(new),"cached",len(rows),"latest",rows[-1]["observed_at"] if rows else "none")
    write(out/"latest.json",result)
if __name__=="__main__":main()
