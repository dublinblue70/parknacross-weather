#!/usr/bin/env python3
"""Validate staged terrain against local source review, then install approved experimental manifests."""
import argparse, hashlib, json, math, shutil, struct
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--staged",default="terrain-extension-staging");p.add_argument("--install",action="store_true");a=p.parse_args()
    reviewed=json.loads((ROOT/"terrain-extension-review.json").read_text())
    source_manifest=json.loads((ROOT/"terrain/manifest.json").read_text())
    source_index={s["file"]:s for s in source_manifest["sources"]}
    ready=[]
    for name,e in reviewed["tiles"].items():
        folder=Path(a.staged)/name; m=json.loads((folder/"manifest.json").read_text())
        if m["status"]!="staged" or m.get("review",{}).get("approved") is not False:raise ValueError("Staging review gate required")
        if m.get("crs")!="EPSG:2157" or m.get("kind")!="bare-earth DTM" or m.get("encoding")!="float32-le" or m.get("vertical_datum")!=source_manifest["vertical_datum"]:raise ValueError("Metadata mismatch")
        if any(m[k]!=e[k] for k in ("x","y","width","height","dx","dy","valid_cells")):raise ValueError("Reviewed grid mismatch: "+name)
        if [s["file"] for s in m["sources"]]!=e["sources"] or any(s!=source_index[s["file"]] for s in m["sources"]):raise ValueError("Reviewed source mismatch")
        n=m["width"]*m["height"]; arrays={}
        for layer in ("elevation","slope","depression","accumulation"):
            x=m["layers"][layer];f=folder/x["file"]
            if f.parent!=folder or not __import__("re").fullmatch(r"terrain-[a-f0-9]{16}-"+layer+r"\.f32",f.name):raise ValueError("Unexpected filename")
            b=f.read_bytes();h=hashlib.sha256(b).hexdigest()
            if len(b)!=n*4 or x["bytes"]!=len(b) or h!=x["sha256"]:raise ValueError("Layer integrity failure")
            if layer=="elevation" and h!=e["elevation_sha256"]:raise ValueError("Local elevation review fingerprint differs; stop publication")
            arrays[layer]=list(struct.unpack("<"+"f"*n,b))
        count=0
        for z,s,d,f in zip(*(arrays[k] for k in ("elevation","slope","depression","accumulation"))):
            if math.isfinite(z):
                count+=1
                if not(-100<=z<=1500 and math.isfinite(d) and d>=0 and math.isfinite(f) and f>=25):raise ValueError("Invalid derived terrain")
                if math.isfinite(s) and not 0<=s<=90:raise ValueError("Invalid slope")
            elif any(map(math.isfinite,(s,d,f))):raise ValueError("Derived data on NoData")
        if count!=e["valid_cells"] or abs(m["grid_coverage_fraction"]-count/n)>1e-8:raise ValueError("Coverage mismatch")
        m["status"]="ready";m["review"]={"approved":True,"date":reviewed["review_date"],"notes":reviewed["review_scope"]}
        ready.append((name,folder,m))
        print(f"{name}: verified {count}/{n} cells, local elevation hash and four layer checksums")
    if a.install:
        for name,folder,m in ready:
            for x in m["layers"].values():shutil.copyfile(folder/x["file"],ROOT/"terrain"/x["file"])
            (ROOT/"terrain"/("manifest-"+name+".json")).write_text(json.dumps(m,indent=2)+"\n")
    else:print("Check only: no live data files changed.")
if __name__=="__main__":main()
