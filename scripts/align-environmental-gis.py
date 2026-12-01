#!/usr/bin/env python3
"""Align reviewed source polygons to the existing regional 20 m ITM grid.
Stage categorical ranks and a conservative independent mask; no publication.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import numpy as np
import rasterio
from rasterio.features import rasterize
from rasterio.transform import from_origin
from shapely.geometry import shape, box, mapping
from shapely.ops import transform, unary_union
from pyproj import Transformer

ROOT=Path(__file__).resolve().parents[1]
KEYS=("soil","permeability","land_cover","coast_mask","water")
FIELDS={"soil":"SOIL_DRAIN","permeability":"SSPERMDESC","land_cover":"LEVEL_2_VALUE"}
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def save(path,data):path.write_text(json.dumps(data,indent=2,allow_nan=False)+"\n")
def run(review_path,out):
    review=json.loads(review_path.read_text())
    if not review.get("review_notes") or review.get("approved_for_research") is not True:
        raise ValueError("Explicit source, licence, classification and geographic coverage review required")
    if review.get("land_mask_reviewed") is not True:
        raise ValueError("Independent coastline and water polygon coverage review required")
    if set(review.get("sources",{}))!=set(KEYS):raise ValueError("All five sources required")
    if out.resolve().is_relative_to(ROOT/"terrain"):raise ValueError("Research output must remain staged outside public terrain folder")
    m=json.loads((ROOT/"terrain/manifest.json").read_text())
    if m.get("status")!="ready" or m.get("crs")!="EPSG:2157" or m.get("dx")!=20 or m.get("dy")!=20:raise ValueError("Reviewed regional grid required")
    w,h=m["width"],m["height"]
    tr=from_origin(m["x"],m["y"],m["dx"],m["dy"])
    extent=box(m["x"]-300,m["y"]-h*m["dy"]-300,m["x"]+w*m["dx"]+300,m["y"]+300)
    project=Transformer.from_crs(4326,2157,always_xy=True).transform
    vectors={};metadata={}
    for k,item in review["sources"].items():
        p=(review_path.parent/item["path"]).resolve()
        if sha(p)!=item.get("sha256") or not all(item.get(t) for t in ("source","licence","date","classification")):raise ValueError("Missing or mismatched provenance: "+k)
        if item.get("coverage_reviewed") is not True:raise ValueError("Unreviewed source coverage: "+k)
        data=json.loads(p.read_text())
        if data.get("type")!="FeatureCollection":raise ValueError("Expected reviewed WGS84 GeoJSON")
        geom=[]
        for f in data.get("features",[]):
            g=shape(f["geometry"])
            if g.is_empty or not g.is_valid or g.geom_type not in ("Polygon","MultiPolygon"):raise ValueError("Invalid polygon; repair and review source explicitly: "+k)
            if any(not math.isfinite(v) for v in g.bounds) or g.bounds[0]<-180 or g.bounds[2]>180 or g.bounds[1]<-90 or g.bounds[3]>90:raise ValueError("Expected WGS84 geometry")
            g=transform(project,g).intersection(extent)
            if not g.is_empty:geom.append((g,f.get("properties") or {}))
        vectors[k]=geom
        metadata[k]={t:item[t] for t in ("source","licence","date","classification","sha256")}
    if not vectors["coast_mask"]:raise ValueError("Coast mask has no land polygons")
    def burn(shapes,fill=np.nan):
        return rasterize(shapes,out_shape=(h,w),transform=tr,fill=fill,dtype="float32") if shapes else np.full((h,w),fill,dtype="float32")
    # 1:250k coastline is a coarse source. Erode the land polygon by 250 m
    # as a conservative exploratory exclusion band, not accuracy certification.
    coast=unary_union([g for g,_ in vectors["coast_mask"]]).buffer(-250)
    land=burn([(mapping(coast),1)] if not coast.is_empty else [],0)
    water=burn([(mapping(g),1) for g,_ in vectors["water"]],0)
    land[(water==1)]=0
    ranks={}
    for k,field in FIELDS.items():
        rankmap=review["sources"][k].get("rank_map",{})
        if not isinstance(rankmap,dict) or not rankmap:raise ValueError("Explicit reviewed rank map required: "+k)
        for label,v in rankmap.items():
            if v is not None and (isinstance(v,bool) or not isinstance(v,(int,float)) or not 0<=v<=1):raise ValueError("Ranks must be in [0,1] or null")
        # Rasterize each reviewed rank separately to flag conflicting overlaps
        # rather than silently choose the last intersecting polygon.
        a=np.full((h,w),np.nan,dtype="float32")
        conflict=np.zeros((h,w),dtype=bool)
        unknown=np.zeros((h,w),dtype=bool)
        excluded=np.zeros((h,w),dtype=bool)
        groups={}
        for g,props in vectors[k]:
            label=str(props.get(field) or "")
            if label not in rankmap:raise ValueError("Unreviewed class "+repr(label)+" in "+k)
            v=rankmap[label]
            if k=="land_cover" and label in review["sources"][k].get("exclude_classes",[]):
                excluded |= burn([(mapping(g),1)],0)==1
                continue
            groups.setdefault(v,[]).append((mapping(g),1))
        for v,shapes in groups.items():
            hits=burn(shapes,0)==1
            if v is None:unknown|=hits;continue
            conflict |= hits & np.isfinite(a) & (a!=v)
            a[hits]=v
        a[conflict|unknown|excluded]=np.nan
        ranks[k]=a
        if k=="land_cover":land[excluded]=0
    if not review["sources"]["land_cover"].get("exclude_classes"):raise ValueError("Review and explicitly exclude water/intertidal classes")
    out.mkdir(parents=True,exist_ok=True)
    profile=dict(driver="GTiff",width=w,height=h,count=1,crs="EPSG:2157",transform=tr,dtype="float32",nodata=np.nan,compress="deflate")
    arrays={}
    for k in ("slope","depression","accumulation"):
        item=m["layers"][k];p=ROOT/"terrain"/item["file"]
        if sha(p)!=item["sha256"] or p.stat().st_size!=w*h*4:raise ValueError("Terrain integrity check failed: "+k)
        arrays[k]=np.fromfile(p,dtype="<f4").reshape(h,w)
    arrays.update(ranks);arrays["land_mask"]=land
    common=(land==1)&np.logical_and.reduce([np.isfinite(v) for v in arrays.values()])
    if common.sum()<9:raise ValueError("Insufficient common reviewed land coverage")
    inputs={}
    for k,a in arrays.items():
        p=out/(k+".tif")
        with rasterio.open(p,"w",**profile) as ds:
            ds.write(a.astype("float32"),1);ds.update_tags(purpose="Experimental research only; not a hazard or flood probability")
        provenance=metadata.get(k)
        if k=="land_mask":provenance={"source":metadata["coast_mask"]["source"]+"; "+metadata["water"]["source"]+"; "+metadata["land_cover"]["source"],"licence":"See reviewed source licences: "+"; ".join(metadata[x]["licence"] for x in ("coast_mask","water","land_cover")),"date":"See source dates: "+"; ".join(metadata[x]["date"] for x in ("coast_mask","water","land_cover")),"classification":"250 m coarse coast exclusion, independent water polygons and reviewed land-cover water/intertidal exclusions"}
        if provenance is None:provenance={"source":"GSI / OPW 2011 published terrain manifest","licence":"CC BY 4.0","date":"2011","classification":k+" in native units; in-grid terrain analysis"}
        inputs[k]={**{x:provenance[x] for x in ("source","licence","date","classification")},"path":p.name,"sha256":sha(p)}
    save(out/"aligned-review.json",{"approved_for_research":True,"land_mask_reviewed":True,"review_notes":review["review_notes"]+"; exploratory 250 m coastal exclusion; independent water coverage subject to source completeness","inputs":inputs})
    save(out/"alignment-report.json",{"status":"staged unvalidated research","grid_cells":w*h,"common_land_cells":int(common.sum()),"source_finite_cells":{k:int(np.isfinite(a).sum()) for k,a in arrays.items()},"land_cells":int((land==1).sum()),"sources":metadata,"limits":"Coarse mask excludes a 250 m coastal band; inland water dataset may omit small water features. Rank values are assumptions, not calibrated."})
    print("Aligned staged research grids:",int(common.sum()),"common land cells")

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--review",type=Path,required=True);p.add_argument("--out",type=Path,required=True);a=p.parse_args();run(a.review,a.out)
