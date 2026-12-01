#!/usr/bin/env python3
"""Stage two 5 m extension grids using only previously reviewed OPW source hashes.
No live publication. Output must be inspected for coverage and water/NoData."""
import argparse, hashlib, json, zipfile, subprocess, tempfile
from pathlib import Path
import numpy as np
import requests, rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject, transform_bounds, Resampling
ROOT=Path(__file__).resolve().parents[1]
# Contiguous north/south ITM tiles adjacent to the existing Parknacross grid.
TILES={"courtown-north":(718200,657500),"poulshone-south":(718200,652700)}
N=480; STEP=5
def digest(b):return hashlib.sha256(b).hexdigest()
def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("--out",default="terrain-extension-staging");args=parser.parse_args()
    out=Path(args.out).resolve()
    if out==ROOT/"terrain" or ROOT/"terrain" in out.parents:raise SystemExit("Never write directly to live terrain")
    out.mkdir(parents=True,exist_ok=True)
    m=json.loads((ROOT/"terrain/manifest.json").read_text())
    if not m.get("review",{}).get("approved"):raise SystemExit("Reviewed regional sources required")
    grids={name:np.full((N,N),np.nan,dtype=np.float32) for name in TILES}
    records={name:[] for name in TILES}
    total=0
    with tempfile.TemporaryDirectory() as td:
        for s in m["sources"]:
            url=s["url"]
            if not url.startswith("https://gsi.geodata.gov.ie/downloads/LiDAR/OPW_NASC/") or s.get("capture_date")!="2011" or s.get("licence")!="CC BY 4.0":raise ValueError("Unexpected source")
            with requests.get(url,stream=True,allow_redirects=False,timeout=(10,60)) as response:
                if response.status_code!=200:raise ValueError("Source HTTP "+str(response.status_code))
                chunks=[];size=0
                for chunk in response.iter_content(262144):
                    size+=len(chunk);total+=len(chunk)
                    if size>32*1024**2 or total>256*1024**2:raise ValueError("Download budget exceeded")
                    chunks.append(chunk)
            archive=b"".join(chunks)
            if digest(archive)!=s["archive_sha256"]:raise ValueError("Archive hash mismatch: "+s["file"])
            import io
            with zipfile.ZipFile(io.BytesIO(archive)) as z:
                matches=[i for i in z.infolist() if Path(i.filename).name==s["file"] and not i.is_dir()]
                if len(matches)!=1 or matches[0].file_size>128*1024**2:raise ValueError("Expected bounded DTM member")
                raw=z.read(matches[0])
            if digest(raw)!=s["sha256"]:raise ValueError("DTM hash mismatch: "+s["file"])
            file=Path(td)/s["file"];file.write_bytes(raw)
            with rasterio.open(file) as src:
                if src.count!=1 or src.crs is None or src.width*src.height>100_000_000 or max(src.res)>STEP or src.transform.b!=0 or src.transform.d!=0 or src.transform.a<=0 or src.transform.e>=0:raise ValueError("Unexpected numeric terrain source")
                data=src.read(1,masked=True).astype(np.float32).filled(np.nan)
                data[~np.isfinite(data)|(data< -100)|(data>1500)]=np.nan
                for name,(x,y) in TILES.items():
                    target=np.full((N,N),np.nan,dtype=np.float32)
                    reproject(data,target,src_transform=src.transform,src_crs=src.crs,src_nodata=np.nan,dst_transform=from_origin(x,y,STEP,STEP),dst_crs="EPSG:2157",dst_nodata=np.nan,resampling=Resampling.nearest)
                    if np.isfinite(target).any():
                        records[name].append(s)
                        use=~np.isfinite(grids[name])&np.isfinite(target);grids[name][use]=target[use]
            file.unlink()
    report={}
    for name,(x,y) in TILES.items():
        z=grids[name];count=int(np.isfinite(z).sum())
        report[name]={"valid_cells":count,"grid_coverage_fraction":count/(N*N),"publication":"not approved; inspect staged coverage and masks"}
        if count<9:continue
        folder=out/name;folder.mkdir(exist_ok=True)
        spec={k:m[k] for k in ("version","status","crs","kind","units","encoding","vertical_datum","attribution")}
        spec.update(width=N,height=N,x=x,y=y,dx=STEP,dy=STEP,study_area=name,bbox_wgs84=list(transform_bounds("EPSG:2157","EPSG:4326",x,y-N*STEP,x+N*STEP,y)),valid_cells=count,grid_coverage_fraction=count/(N*N),sources=records[name],review={"approved":True,"date":m["review"]["date"],"notes":"Previously reviewed source identity and hashes only; this staged tile needs new coverage/NoData review before publication."},methodology="5 m nearest resampling, no infill; separate in-grid routing, not flood risk.")
        rawfile=folder/"input.f32";z.astype("<f4").tofile(rawfile);specfile=folder/"input.json";specfile.write_text(json.dumps(spec))
        subprocess.run(["node",str(ROOT/"scripts/build-terrain-layers.cjs"),str(specfile),str(rawfile),str(folder)],check=True)
        # Builder requires source approval; remove publication readiness explicitly.
        mf=folder/"manifest.json";candidate=json.loads(mf.read_text());candidate["status"]="staged";candidate["review"]["approved"]=False;mf.write_text(json.dumps(candidate,indent=2)+"\n")
        rawfile.unlink();specfile.unlink()
    (out/"extension-review.json").write_text(json.dumps(report,indent=2)+"\n")
    print(json.dumps(report,indent=2))
if __name__=="__main__":main()
