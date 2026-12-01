#!/usr/bin/env python3
"""Download bounded, unreviewed vector candidates for the published 20 m pilot.
No public publication. All service IDs, source dates, hashes and class counts
are recorded for review. GeoJSON geometries returned in WGS84.
"""
import argparse
import collections
import datetime as dt
import hashlib
import json
from pathlib import Path
import requests

ROOT=Path(__file__).resolve().parents[1]
GSI="https://gsi.geodata.gov.ie/server/rest/services/Groundwater/"
TAILTE="https://services-eu1.arcgis.com/FH5XCsx8rYXqnjF5/arcgis/rest/services/"
SOURCES={
 "soil":(GSI+"IE_GSI_Groundwater_Recharge_40K_IE26_ITM/FeatureServer/1",["SOIL_DRAIN"],"https://data.gov.ie/dataset/gsi-groundwater-recharge"),
 "permeability":(GSI+"IE_GSI_Subsoil_Permeability_40K_IE26_ITM/FeatureServer/0",["SSPERMDESC"],"https://data.gov.ie/dataset/groundwater-subsoil-permeability-140000-ireland-roi-itm"),
 "land_cover":(TAILTE+"MapGenieNationalLandCover2018ITM/FeatureServer/0",["LEVEL_1_VALUE","LEVEL_2_VALUE"],"https://data.gov.ie/dataset/high-value-dataset-national-land-cover-20181"),
 "coast_mask":(TAILTE+"Landmask___OSi_National_250k_Map_Of_Ireland/FeatureServer/0",[],"https://data.gov.ie/dataset/landmask-national-250k-map-of-ireland"),
 "water":(TAILTE+"Water/FeatureServer/6",[],"https://data.gov.ie/dataset/high-value-dataset-water1"),
}
LIMIT=80*1024*1024
def save(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,allow_nan=False,indent=2)+"\n",encoding="utf-8")
def query(url,params):
    with requests.get(url,params=params,timeout=(10,60),stream=True) as resp:
        resp.raise_for_status()
        raw=bytearray()
        for chunk in resp.iter_content(256*1024):
            raw.extend(chunk)
            if len(raw)>LIMIT:raise ValueError("Response exceeds bounded download limit")
    data=json.loads(raw)
    if not isinstance(data,dict) or data.get("error") or data.get("exceededTransferLimit") or data.get("properties",{}).get("exceededTransferLimit"):
        raise ValueError("Service error or truncated response")
    return data

def acquire(out):
    out.mkdir(parents=True,exist_ok=True)
    m=json.loads((ROOT/"terrain/manifest.json").read_text())
    if m.get("status")!="ready" or m.get("crs")!="EPSG:2157":raise ValueError("Published regional grid required")
    # Include 300 m around the grid to allow independent coastline screening.
    x,y=m["x"],m["y"]; w,h=m["width"],m["height"]; dx,dy=m["dx"],m["dy"]
    bbox=[x-300,y-h*dy-300,x+w*dx+300,y+300]
    inventory={"status":"unreviewed candidates","checked_at":dt.datetime.now(dt.timezone.utc).isoformat(),"target_grid":{k:m[k] for k in ("x","y","width","height","dx","dy","crs")},"query_bbox_itm":bbox,"sources":{}}
    for name,(url,fields,catalogue) in SOURCES.items():
        rec={"service":url,"catalogue":catalogue,"review_required":True}
        inventory["sources"][name]=rec
        try:
            meta=query(url,{"f":"json"})
            oid=meta.get("objectIdField") or next((f["name"] for f in meta.get("fields",[]) if f.get("type")=="esriFieldTypeOID"),None)
            if not oid or meta.get("geometryType")!="esriGeometryPolygon":raise ValueError("Unexpected source metadata")
            if not set(fields).issubset({f["name"] for f in meta.get("fields",[])}):raise ValueError("Source attributes changed")
            save(out/(name+"-metadata.json"),meta)
            q={"f":"json","where":"1=1","geometry":",".join(map(str,bbox)),"geometryType":"esriGeometryEnvelope","inSR":"2157","spatialRel":"esriSpatialRelIntersects","returnIdsOnly":"true"}
            ids=query(url+"/query",q).get("objectIds")
            if not isinstance(ids,list) or len(ids)>15000 or any(not isinstance(i,int) for i in ids):raise ValueError("Missing or excessive object IDs")
            ids=sorted(set(ids));features=[];seen=set();total=0
            for i in range(0,len(ids),100):
                part=ids[i:i+100]
                d=query(url+"/query",{"f":"geojson","objectIds":",".join(map(str,part)),"outFields":",".join([oid]+fields),"outSR":"4326","returnGeometry":"true"})
                if d.get("type")!="FeatureCollection" or not isinstance(d.get("features"),list):raise ValueError("Expected GeoJSON feature collection")
                for f in d["features"]:
                    prop=f.get("properties") or {}; fid=prop.get(oid,f.get("id")); geom=f.get("geometry") or {}
                    if fid not in part or fid in seen or geom.get("type") not in ("Polygon","MultiPolygon"):raise ValueError("Unexpected feature ID or geometry")
                    seen.add(fid);features.append(f)
                total+=len(json.dumps(d,separators=(",",":")))
                if total>LIMIT:raise ValueError("Candidate geometry exceeds size budget")
            if seen!=set(ids):raise ValueError("Feature retrieval incomplete")
            path=out/(name+".geojson")
            save(path,{"type":"FeatureCollection","features":features})
            rec.update(status="downloaded_unreviewed",feature_count=len(features),file=path.name,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                       classes={field:dict(collections.Counter(str((f.get("properties") or {}).get(field)) for f in features)) for field in fields},
                       copyright=meta.get("copyrightText"),last_edit=meta.get("editingInfo",{}).get("lastEditDate"))
        except Exception as e:
            rec.update(status="unavailable",error=str(e)[:500])
        save(out/"inventory.json",inventory)
    print(json.dumps(inventory,indent=2))
    if any(v.get("status")!="downloaded_unreviewed" for v in inventory["sources"].values()):raise SystemExit(1)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--out",type=Path,default=Path("gis-candidates"));acquire(p.parse_args().out)
