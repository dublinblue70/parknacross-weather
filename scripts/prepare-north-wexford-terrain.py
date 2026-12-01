#!/usr/bin/env python3
"""Acquire official OPW candidate files; build a reviewed, compact DTM publication.
Never automatically publish downloaded files. Run from repository root.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse
import zipfile

BBOX = (-6.30, 52.58, -6.20, 52.66)  # pilot: Courtown–Ardamine coastal area
CATALOGUES = {
    "OPW coastal 2006-07": "https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_OPW_IE26_ITM/FeatureServer/3/query",
    "OPW NASC 2011": "https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_OPW_NASC_IE26_ITM/FeatureServer/3/query",
}
MAX_DOWNLOAD = 32 * 1024 * 1024
MAX_TOTAL = 256 * 1024 * 1024
ROOT = Path(__file__).resolve().parents[1]

def write_json(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, allow_nan=False) + "\n", encoding="utf-8")

def official_download(url):
    p = urlparse(str(url))
    return (p.scheme == "https" and p.hostname == "gsi.geodata.gov.ie"
            and p.path.startswith("/downloads/") and not p.username and not p.password
            and p.port in (None, 443))

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def acquire(args):
    import requests
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    bbox = (-6.52, 52.51, -6.12, 52.78) if args.scope == "regional" else BBOX
    if args.scope == "regional" and args.download:
        raise ValueError("Regional inventory is catalogue-only until coverage and licences are reviewed")
    catalogues = dict(CATALOGUES)
    if args.scope == "regional":
        catalogues["TII 2010–11 corridor survey"] = "https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_TII_IE26_ITM/FeatureServer/0/query"
    inventory = {"bbox_wgs84": bbox, "scope": "Gorey and inland regional screening envelope, not delineated catchments" if args.scope == "regional" else "North Wexford coastal pilot, not entire catchments",
                 "status": "unreviewed candidates", "catalogues": {}, "candidates": []}
    by_url = {}
    for survey, endpoint in catalogues.items():
        try:
            q = dict(f="json", where="1=1", geometry=",".join(map(str, bbox)),
                     geometryType="esriGeometryEnvelope", inSR=4326,
                     spatialRel="esriSpatialRelIntersects", outFields="*",
                     returnGeometry="false", resultRecordCount=1000)
            response = requests.get(endpoint, params=q, timeout=(10, 35))
            response.raise_for_status()
            data = response.json()
            if "error" in data or not isinstance(data.get("features"), list) or data.get("exceededTransferLimit"):
                raise RuntimeError("Catalogue error or truncated result")
            inventory["catalogues"][survey] = {"url": endpoint, "count": len(data["features"])}
            for feature in data["features"]:
                a = feature.get("attributes", {})
                url = a.get("DATA_URL", "")
                key = (survey, a.get("OBJECTID"))
                item = {"survey": survey, "catalogue": endpoint, "attributes": a,
                        "download_status": "not requested"}
                inventory["candidates"].append(item)
                if official_download(url) and ("cc by 4.0" in str(a.get("LICENCE","")).lower() or "creativecommons.org/licenses/by/4.0" in str(a.get("LICENCE","")).lower() or "creative commons attribution 4.0" in str(a.get("LICENCE","")).lower()):
                    by_url.setdefault(url, []).append(item)
                else:
                    item["download_status"] = "URL or CC BY 4.0 metadata requires manual official-source review"
        except Exception as e:
            inventory["catalogues"][survey] = {"url": endpoint, "error": str(e)}
    total = 0
    if args.download:
        for url, items in list(by_url.items())[:args.limit]:
            path = out / (hashlib.sha256(url.encode()).hexdigest()[:16] + ".download")
            try:
                if total >= MAX_TOTAL:
                    raise RuntimeError("Total download budget exhausted")
                # No redirects to unreviewed download hosts.
                with requests.get(url, stream=True, allow_redirects=False, timeout=(10, 60)) as response:
                    if response.status_code != 200:
                        raise RuntimeError("HTTP " + str(response.status_code))
                    with path.open("wb") as file:
                        size = 0
                        for chunk in response.iter_content(256 * 1024):
                            size += len(chunk)
                            if size > MAX_DOWNLOAD or total + size > MAX_TOTAL:
                                raise RuntimeError("Download exceeds pilot size budget")
                            file.write(chunk)
                total += path.stat().st_size
                archive_members = []
                if zipfile.is_zipfile(path):
                    with zipfile.ZipFile(path) as z:
                        archive_members = [v.filename for v in z.infolist()
                                           if not v.is_dir() and v.filename.lower().endswith((".tif", ".tiff", ".asc"))][:200]
                else:
                    with path.open("rb") as stream:
                        magic = stream.read(4)
                    if magic not in (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+"):
                        raise RuntimeError("Not a ZIP or TIFF payload")
                for item in items:
                    item.update(download_status="downloaded, not reviewed", file=path.name,
                                sha256=digest(path), raster_candidates=archive_members)
            except Exception as e:
                path.unlink(missing_ok=True)
                for item in items:
                    item["download_status"] = str(e)
    inventory["download_bytes"] = total
    write_json(out / "inventory.json", inventory)
    print(json.dumps({"catalogues": inventory["catalogues"], "candidates": len(inventory["candidates"]),
                      "download_bytes": total}, indent=2))
    if all("error" in item for item in inventory["catalogues"].values()):
        raise RuntimeError("No catalogue could be queried")

def prepare(args):
    import numpy as np
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import reproject, transform_bounds, Resampling
    review_path = Path(args.review)
    review = json.loads(review_path.read_text(encoding="utf-8"))
    if review.get("approved") is not True or not review.get("review_date") or not review.get("review_notes"):
        raise ValueError("A documented source/coverage review is required")
    if review.get("water_and_nodata_reviewed") is not True or review.get("bare_earth_verified") is not True:
        raise ValueError("Verify bare-earth identity, sea/NoData masks and source provenance")
    datum = str(review.get("vertical_datum", "")).strip()
    if not datum or datum.lower() in ("unknown", "unverified"):
        raise ValueError("Source vertical datum is required")
    entries = review.get("sources", [])
    if not isinstance(entries, list) or not entries or len(entries) > 40:
        raise ValueError("Provide 1–40 reviewed numeric DTM sources")
    records, paths, resolutions = [], [], []
    for e in entries:
        path = (review_path.parent / e["path"]).resolve()
        if path.suffix.lower() not in (".tif", ".tiff"):
            raise ValueError("Extract verified numeric GeoTIFFs first")
        if not official_download(e["url"]) or e.get("licence") != "CC BY 4.0" or not e.get("capture_date"):
            raise ValueError("Official source URL, verified CC BY 4.0 licence and capture date required")
        if e.get("vertical_datum") != datum or e.get("kind") != "bare-earth DTM":
            raise ValueError("Incompatible datum or non-DTM source")
        sha = digest(path)
        if sha != e.get("sha256"):
            raise ValueError("Reviewed file hash mismatch: " + path.name)
        with rasterio.open(path) as src:
            if src.crs is None or src.crs.to_epsg() != 2157 or src.count != 1 or src.transform.b != 0 or src.transform.d != 0 or src.transform.a <= 0 or src.transform.e >= 0:
                raise ValueError("Expected north-up single-band ITM GeoTIFF: " + path.name)
            if src.width * src.height > 100_000_000 or max(src.res) > 100:
                raise ValueError("Input raster size/resolution outside pilot limits")
            resolutions.append(max(src.res))
        paths.append(path)
        records.append({"file": path.name, "url": e["url"], "sha256": sha,
                        "capture_date": e["capture_date"], "licence": e["licence"],
                        "vertical_datum": datum, "native_resolution_m": resolutions[-1]})
    xmin, ymin, xmax, ymax = transform_bounds("EPSG:4326", "EPSG:2157", *BBOX, densify_pts=21)
    # Choose no finer than the coarsest source and a maximum 512 x 512 target.
    step = math.ceil(max(args.resolution, max(resolutions), (xmax-xmin)/510, (ymax-ymin)/510))
    if step > 100:
        raise ValueError("Target grid resolution exceeds limit")
    x = math.floor(xmin / step) * step
    y = math.ceil(ymax / step) * step
    w, h = math.ceil((xmax-x)/step), math.ceil((y-ymin)/step)
    if w*h > 262144:
        raise ValueError("Grid exceeds browser budget")
    transform = from_origin(x, y, step, step)
    z = np.full((h, w), np.nan, dtype=np.float32)
    # Explicit reviewed source order resolves overlaps. Nearest sampling preserves
    # source NoData rather than interpolating across missing coverage.
    for path in paths:
        with rasterio.open(path) as src:
            raw = src.read(1, masked=True).astype(np.float32).filled(np.nan)
            raw[~np.isfinite(raw) | (raw < -100) | (raw > 1500)] = np.nan
            tile = np.full((h,w), np.nan, dtype=np.float32)
            reproject(raw, tile, src_transform=src.transform, src_crs=src.crs,
                      src_nodata=np.nan, dst_transform=transform, dst_crs="EPSG:2157",
                      dst_nodata=np.nan, resampling=Resampling.nearest)
            use = ~np.isfinite(z) & np.isfinite(tile)
            z[use] = tile[use]
    count = int(np.isfinite(z).sum())
    if count < 9:
        raise ValueError("No meaningful numeric coverage in coastal pilot")
    # Publication is intentionally staged outside the live terrain folder.
    out = Path(args.out)
    if out.resolve() == (ROOT / "terrain").resolve():
        raise ValueError("Prepare in a staging folder; review before publishing")
    out.mkdir(parents=True, exist_ok=True)
    raw = out / "input.f32"
    z.astype("<f4").tofile(raw)
    metadata = dict(version=1, status="ready", crs="EPSG:2157", kind="bare-earth DTM",
                    units="m", encoding="float32-le", width=w, height=h, x=x, y=y,
                    dx=step, dy=step, vertical_datum=datum, sources=records,
                    study_area="Courtown–Ardamine coastal pilot", bbox_wgs84=BBOX,
                    valid_cells=count, grid_coverage_fraction=count/(w*h),
                    review={"approved":True, "date":review["review_date"], "notes":review["review_notes"]},
                    methodology="Nearest resampled, partial coverage; experimental in-grid terrain analysis. Not flood extent or risk.")
    spec = out / "input.json"
    write_json(spec, metadata)
    subprocess.run(["node", str(ROOT/"scripts"/"build-terrain-layers.cjs"), str(spec), str(raw), str(out)], check=True)
    raw.unlink()
    spec.unlink()
    print(f"Prepared {w} x {h} grid at {step} m; {count}/{w*h} cells have data. Review staged outputs before publication.")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    a = sub.add_parser("acquire")
    a.add_argument("--out", default="terrain-candidates")
    a.add_argument("--scope", choices=("pilot","regional"), default="pilot")
    a.add_argument("--download", action="store_true")
    a.add_argument("--limit", type=int, choices=range(1, 25), default=12)
    p = sub.add_parser("prepare")
    p.add_argument("--review", required=True)
    p.add_argument("--out", default="terrain-staging")
    p.add_argument("--resolution", type=float, default=20)
    args = parser.parse_args()
    if args.command == "acquire":
        acquire(args)
    else:
        if not math.isfinite(args.resolution) or not 1 <= args.resolution <= 100:
            parser.error("Resolution must be 1–100 m")
        prepare(args)

if __name__ == "__main__":
    main()
