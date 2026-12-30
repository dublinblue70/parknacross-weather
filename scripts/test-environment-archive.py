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
