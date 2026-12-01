#!/usr/bin/env python3
"""Compare independently surveyed EPSG:2157 / Malin Head points with published DTM.
No synthetic or DTM-derived values are treated as field observations."""
import argparse, csv, json, math, struct
from pathlib import Path
from statistics import mean, median
ROOT=Path(__file__).resolve().parents[1]
FIELDS=("point_id","easting_m","northing_m","survey_elevation_m","vertical_datum","survey_date","method","vertical_uncertainty_m","source")
def compare(points, manifest, data):
    rows=[]; residuals=[]; seen=set()
    for p in points:
        row={"point_id":p.get("point_id",""),"status":"excluded"}
        try:
            if not all(p.get(k,"").strip() for k in FIELDS): raise ValueError("Missing survey metadata")
            if p["point_id"] in seen: raise ValueError("Duplicate point ID")
            seen.add(p["point_id"])
            if p["vertical_datum"].strip().lower()!="malin head": raise ValueError("Vertical datum must be Malin Head")
            if p["method"].strip().lower() not in ("surveyed benchmark","survey-grade gnss","total station","differential levelling"): raise ValueError("Independent survey method required; phone GPS and DTM-derived heights excluded")
            x,y,z,u=(float(p[k]) for k in ("easting_m","northing_m","survey_elevation_m","vertical_uncertainty_m"))
            if not all(map(math.isfinite,(x,y,z,u))) or u<=0: raise ValueError("Invalid coordinates, height or uncertainty")
            from datetime import date
            date.fromisoformat(p["survey_date"])
            c=math.floor((x-manifest["x"])/manifest["dx"]);r=math.floor((manifest["y"]-y)/manifest["dy"])
            if not(0<=c<manifest["width"] and 0<=r<manifest["height"]): raise ValueError("Outside published grid")
            model=struct.unpack_from("<f",data,4*(r*manifest["width"]+c))[0]
            if not math.isfinite(model): raise ValueError("DTM NoData")
            delta=model-z;residuals.append(delta)
            row.update(status="compared",survey_elevation_m=z,dtm_elevation_m=model,residual_m=delta,vertical_uncertainty_m=u)
        except (ValueError,TypeError,KeyError) as e: row["reason"]=str(e)
        rows.append(row)
    n=len(residuals)
    return {"compared":n,"excluded":len(rows)-n,"bias_m":mean(residuals) if n else None,"mae_m":mean(map(abs,residuals)) if n else None,"rmse_m":math.sqrt(mean(v*v for v in residuals)) if n else None,"median_residual_m":median(residuals) if n else None,"status":"observational comparison only" if n else "independent validation pending","rows":rows}
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("points",type=Path);parser.add_argument("--grid",choices=["5m","20m"],default="5m");parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    m=json.loads((ROOT/"terrain"/("manifest-5m.json" if args.grid=="5m" else "manifest.json")).read_text())
    layer=m["layers"]["elevation"];data=(ROOT/"terrain"/layer["file"]).read_bytes()
    import hashlib
    if hashlib.sha256(data).hexdigest()!=layer["sha256"]: raise SystemExit("Elevation checksum mismatch")
    with args.points.open(newline="",encoding="utf-8-sig") as file:
        reader=csv.DictReader(file)
        if not set(FIELDS).issubset(reader.fieldnames or []): raise SystemExit("Missing required CSV columns")
        report=compare(list(reader),m,data)
    report.update(grid=args.grid,dtm_sha256=layer["sha256"],limitations="Residuals include survey uncertainty, spatial sampling and terrain change since 2011; no flood-risk validation or accuracy certification.")
    text=json.dumps(report,indent=2,allow_nan=False)+"\n"
    if args.output: args.output.write_text(text)
    else: print(text,end="")
if __name__=="__main__":main()
