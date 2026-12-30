import importlib.util
from pathlib import Path
import copy
spec=importlib.util.spec_from_file_location('archive',Path(__file__).with_name('archive-environment.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
old={'station_day':'2026-12-29','sampled_at':'2026-12-30T07:17:00+00:00','daily_status':'observed','daily_rain_mm':1,'cahore':{'status':'observed','water_level_m':1.2},'boleany':{'status':'unavailable'},'warnings':{'status':'unavailable'},'rain_events_status':'unavailable'}
new={'station_day':'2026-12-29','sampled_at':'2026-12-30T12:17:00+00:00','daily_status':'observed','daily_rain_mm':99,'cahore':{'status':'observed','water_level_m':2},'boleany':{'status':'observed','water_level_m':.56,'observed_at':'2026-12-30T12:00:00+00:00'},'warnings':{'status':'feed_observed','items':[]},'rain_events_status':'available','rain_events':[]}
merged=m.merge_missing(copy.deepcopy(old),new)
assert merged['daily_rain_mm']==1 and merged['cahore']['water_level_m']==1.2
assert merged['sampled_at']==old['sampled_at']
assert merged['boleany']['observed_at']==new['boleany']['observed_at'] and merged['boleany']['recovered_at']==new['sampled_at']
assert merged['warnings']['recovered_at']==new['sampled_at']
assert m.merge_missing(copy.deepcopy(old),{**new,'station_day':'2026-12-30'})==old
print('PASS: archive recovery preserves original observations and timestamps')
import tempfile, datetime as dt, json
from zoneinfo import ZoneInfo
with tempfile.TemporaryDirectory() as tmp:
    m.OUT=Path(tmp)
    (m.OUT/'2026-12-01.json').write_text(json.dumps({"station_day":"2026-11-30","sampled_at":"2026-12-01T12:00:00+00:00","daily_rain_mm":0,"antecedent_7_completed_days_mm":0}))
    (m.OUT/'2026-12-03.json').write_text(json.dumps({"station_day":"2026-12-02","sampled_at":"2026-12-03T12:00:00+00:00","daily_rain_mm":3,"antecedent_7_completed_days_mm":0}))
    now=dt.datetime(2026,12,4,12,tzinfo=ZoneInfo("UTC"))
    m.recover_rain({"days":[{"day":"2026-12-01","rain_mm":4.3,"sample_count":288}]}, "fixture", now)
    recovered=json.loads((m.OUT/'2026-12-02.json').read_text())
    assert recovered["record_kind"]=="recovered_rainfall_only" and recovered["daily_rain_mm"]==4.3
    assert recovered["archive_day"]=="2026-12-02" and recovered["sampled_at"]==now.isoformat()
    assert recovered["cahore"]["status"]=="unavailable" and recovered["warnings"]["status"]=="unavailable"
print("PASS: missing archive date recovery, without fabricated historical gauge or warning data")
