#!/usr/bin/env python3
"""Stage named GSI catalogue DTM candidates for independent review, never publish a grid."""
import argparse, hashlib, io, json, zipfile
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

BASE = "https://gsi.geodata.gov.ie/server/rest/services/Lidar/"
CANDIDATES = [
    ("Gorey", 52.6761, -6.2928, "OPW_3219", "IE_GSI_LiDAR_Coverage_OPW_NASC_IE26_ITM/FeatureServer/3/query"),
    ("Gorey", 52.6761, -6.2928, "TII_2458", "IE_GSI_LiDAR_Coverage_TII_IE26_ITM/FeatureServer/0/query"),
    ("Cahore", 52.568943, -6.201724, "OPW_582", "IE_GSI_LiDAR_Coverage_OPW_IE26_ITM/FeatureServer/3/query"),
]
class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs): return None
def get(url, limit):
    u = urlsplit(url)
    if u.scheme != "https" or u.hostname != "gsi.geodata.gov.ie" or u.port not in (None, 443) or u.username: raise ValueError("Unexpected source host")
    with build_opener(NoRedirect()).open(Request(url,headers={"User-Agent":"Parknacross GIS source review"}),timeout=45) as r:
        data = r.read(limit+1)
        if len(data)>limit: raise ValueError("Download exceeds review budget")
        return data
def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument("--out",type=Path,required=True);args=parser.parse_args()
    out=args.out.resolve()
    live=(Path(__file__).resolve().parents[1]/"terrain").resolve()
    if out==live or live in out.parents:raise SystemExit("Never stage in live terrain")
    out.mkdir(parents=True,exist_ok=True)
    records=[]
    for place,lat,lon,tile,service in CANDIDATES:
        query=BASE+service+"?"+urlencode({"f":"json","where":"1=1","geometry":f"{lon},{lat}","geometryType":"esriGeometryPoint","inSR":"4326","spatialRel":"esriSpatialRelIntersects","outFields":"*","returnGeometry":"true","outSR":"4326","resultRecordCount":20})
        record={"place":place,"point":[lon,lat],"tile":tile,"catalogue_query":query,"publication":"unreviewed; never publish from this workflow"}
        try:
            result=json.loads(get(query,2*1024**2))
            if result.get("error") or result.get("exceededTransferLimit"):raise ValueError("Incomplete catalogue response")
            matches=[f for f in result.get("features",[]) if str(f.get("attributes",{}).get("DATA_NAME","")).strip().upper()==tile]
            if len(matches)!=1:raise ValueError("Named candidate no longer uniquely returned")
            a=matches[0]["attributes"];record.update(catalogue=a,geometry=matches[0].get("geometry"))
            licence=str(a.get("LICENCE","")).lower().strip()
            if "cc by 4.0" not in licence and "creativecommons.org/licenses/by/4.0" not in licence:raise ValueError("CC BY 4.0 licence not established")
            url=a["DATA_URL"];archive=get(url,80*1024**2)
            with zipfile.ZipFile(io.BytesIO(archive)) as z:
                members=[{"name":i.filename,"bytes":i.file_size} for i in z.infolist() if not i.is_dir()]
                if len(members)>5000:raise ValueError("Unexpected archive member count")
                # Do not extract arbitrary archive paths or infer usable coverage.
                raster=[m for m in members if Path(m["name"]).suffix.lower() in {".tif",".tiff",".asc",".img",".xyz",".flt"}]
                if not raster:raise ValueError("No potential raster members")
            name=tile+".zip";(out/name).write_bytes(archive)
            record.update(status="downloaded_unreviewed",file=name,archive_sha256=hashlib.sha256(archive).hexdigest(),raster_candidates=raster)
        except Exception as exc:record.update(status="not_acquired",reason=str(exc))
        records.append(record)
        print(place,tile,record["status"],record.get("reason",""))
    (out/"terrain-candidate-inventory.json").write_text(json.dumps(records,indent=2)+"\n")
    if not all(r["status"]=="downloaded_unreviewed" for r in records):raise SystemExit(1)
if __name__=="__main__":main()
