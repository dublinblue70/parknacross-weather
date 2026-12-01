#!/usr/bin/env python3
"""Stage research-only six-factor spatial screening scenarios on an aligned ITM grid.

Inputs: reviewed slope/depression/accumulation rasters in native units; reviewed
soil/permeability/land-cover rank rasters in [0,1]; independent land mask (1 land,
0 water/excluded). No hazard probabilities or classes. No automatic publication.
"""
import argparse
import hashlib
import json
from pathlib import Path
import numpy as np
import rasterio

KEYS=("slope","depression","accumulation","soil","permeability","land_cover","land_mask")
WEIGHTS={
    "equal_exploratory": [1/6]*6,
    "terrain_emphasis": [.25,.25,.25,1/12,1/12,1/12],
    "surface_emphasis": [1/12,1/12,1/12,.25,.25,.25],
}

def scenarios(arr):
    slope,depth,area,soil,perm,cover,land=(arr[k] for k in KEYS)
    valid=np.logical_and.reduce([np.isfinite(arr[k]) for k in KEYS]) & (land==1)
    valid &= (slope>=0)&(slope<=90)&(depth>=0)&(area>0)
    for v in (soil,perm,cover):valid &= (v>=0)&(v<=1)
    # Continuous illustrative transforms. Explicit, uncalibrated scales,
    # chosen as a sensitivity experiment, not physical thresholds.
    ranks=np.stack([1/(1+slope/2),np.clip(depth/.25,0,1),
                    np.clip(np.log1p(np.maximum(area,0))/np.log1p(50000),0,1),
                    soil,perm,cover])
    outputs={k:np.where(valid,np.einsum("i,ijk->jk",w,ranks),np.nan).astype("float32") for k,w in WEIGHTS.items()}
    stack=np.stack(list(outputs.values()))
    outputs["weight_sensitivity"]=np.where(valid,np.max(stack,axis=0)-np.min(stack,axis=0),np.nan).astype("float32")
    return outputs,valid

def run(review_path,out):
    review=json.loads(review_path.read_text())
    if review.get("approved_for_research") is not True or review.get("land_mask_reviewed") is not True or not review.get("review_notes"):
        raise ValueError("Reviewed inputs and independent land/water mask required")
    inputs=review.get("inputs",{})
    if set(inputs)!=set(KEYS):raise ValueError("All seven aligned inputs required")
    arr={};ref=None;provenance={}
    for k,item in inputs.items():
        path=(review_path.parent/item["path"]).resolve()
        sha=hashlib.sha256(path.read_bytes()).hexdigest()
        if sha!=item.get("sha256") or not item.get("source") or not item.get("licence") or not item.get("date") or not item.get("classification"):
            raise ValueError("Incomplete review or hash mismatch: "+k)
        with rasterio.open(path) as ds:
            sig=(ds.crs,ds.transform,ds.width,ds.height)
            if ds.crs is None or ds.crs.to_epsg()!=2157 or ds.count!=1 or ds.transform.b!=0 or ds.transform.d!=0 or ds.transform.a<=0 or ds.transform.e>=0 or ds.width*ds.height>4000000:
                raise ValueError("Expected bounded single-band north-up ITM raster")
            if ref is None:ref=sig;profile=ds.profile.copy()
            if sig!=ref:raise ValueError("All inputs must have identical alignment and extent")
            arr[k]=ds.read(1,masked=True).astype("float32").filled(np.nan)
        provenance[k]={key:item[key] for key in ("source","licence","date","classification","sha256")}
    for k in ("soil","permeability","land_cover"):
        v=arr[k][np.isfinite(arr[k])]
        if np.any((v<0)|(v>1)):raise ValueError("Rank raster outside [0,1]: "+k)
    v=arr["land_mask"][np.isfinite(arr["land_mask"])]
    if not np.all(np.isin(v,[0,1])):raise ValueError("Land mask must contain only 0,1 or NoData")
    output,valid=scenarios(arr)
    if valid.sum()<9:raise ValueError("Insufficient common land coverage")
    out.mkdir(parents=True,exist_ok=True)
    profile.update(driver="GTiff",dtype="float32",nodata=np.nan,compress="deflate")
    for k,a in output.items():
        with rasterio.open(out/(k+".tif"),"w",**profile) as ds:
            ds.write(a,1);ds.update_tags(purpose="Experimental relative indicators only; not validated hazard, probability or flood risk.")
    report={"status":"unvalidated research only","valid_cells":int(valid.sum()),"total_cells":int(valid.size),
        "weights":WEIGHTS,"inputs":provenance,"review_notes":review["review_notes"],
        "limits":"Illustrative ranks and weights, correlated factors, map scales/dates differ; not hydraulic modelling. NoData is unknown. No flood-risk categories or public publication."}
    (out/"research-report.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--review",type=Path,required=True);p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    if args.out.resolve().name=="terrain":raise ValueError("Use a separate research staging directory")
    run(args.review,args.out)
