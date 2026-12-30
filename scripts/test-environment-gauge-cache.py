import importlib.util
import datetime as dt
from pathlib import Path
spec=importlib.util.spec_from_file_location("cache",Path(__file__).with_name("cache-environment-gauges.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
now=dt.datetime(2026,12,30,12,tzinfo=dt.timezone.utc)
rows=m.csv_rows("date,value\n2026-12-30 11:45:00,0.56\n2026-12-30 11:45:00,0.56\n2026-12-30 11:30:00,0.54\n2026-12-30 12:30:00,9\n",now)
assert len(rows)==2 and m.fresh(rows,now)
g={"features":[{"properties":{"station_ref":"11061","sensor_ref":"0001","datetime":"2026-12-30 11:55:00","value":"1.7"}},{"properties":{"station_ref":"11001","sensor_ref":"0002","datetime":"2026-12-30 11:55:00","value":"99"}},{"properties":{"station_ref":"11001","sensor_ref":"0001","datetime":"2026-12-30 11:55:00","value":"0.55"}}]}
assert m.geo_rows(g,"11001",now)[0]["water_level_m"]==.55
assert len(m.merge(rows,m.geo_rows(g,"11001",now),now))==3
assert m.merge(rows,[],now)==rows and not m.fresh(rows,now+dt.timedelta(hours=3))
print("PASS: public gauge timestamps, station/sensor filters, deduplication and stale cache")
