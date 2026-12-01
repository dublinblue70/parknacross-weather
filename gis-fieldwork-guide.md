# Fieldwork and QGIS/QField

## Planned monitoring locations
Use the coastal register's stable site IDs. Locations are proposals, not surveyed points. Choose accessible stable landmarks on public ground; do not enter floodwater, climb unstable cliffs, or access private land without permission. Record coordinates, accuracy, repeatable bearing, feature type, tide, capture time, rainfall context and photo reference. Revisit after storms only when safe. Keep repeat photographs with consistent framing. A shoreline GPS separation is not an erosion rate.

## Drainage observations
Use the local recorder (blocked drain, drainage channel, culvert inlet/outlet, road drainage, stream overflow) or the drainage CSV. Record actual observed condition separately from modelled pathways; lack of reports is not evidence that drainage is clear. Never infer a buried culvert from terrain. No private survey records are automatically uploaded.

## QGIS and QField
1. Download the blank registers and local recorder GeoJSON. Open GeoJSON (WGS 84 / EPSG:4326) in QGIS; use longitude as X and latitude as Y for populated CSVs. Blank registers intentionally have no coordinates.
2. Create a private GeoPackage in EPSG:2157; create point layers for drainage observations and repeat shoreline sites, using the supplied column names. Add fields for observed date, accuracy, notes, site ID and verification status. Use value maps for feature type and condition.
3. Save a QGIS project, add permitted offline basemaps and the published terrain ASCII grids (assign EPSG:2157; NoData -9999). Install QFieldSync and package the project for QField. Test on a small sample before fieldwork.
4. Use QField to collect locations, accuracy and observations; retain original records and sync/export back to QGIS privately. Confirm geometry, CRS and field names before merging. QField project packaging and device sync require QGIS/QField; no prebuilt QField project or automatic sync is claimed.

## Independent hydrology comparison
Export the same 5 m elevation raster, assign EPSG:2157, retain its extent and NoData. In QGIS Processing use GRASS r.watershed with single-flow direction enabled, or another documented independent flow-routing implementation. Use the same cell size and outlet; run r.water.outlet with the GRASS drainage direction raster. Compare total area, outlet snapping, boundary/NoData contact and spatial intersection with the browser catchment mask. Compare using identical raster coverage; different depression filling, flat routing and outlet rules may yield different results. Record algorithm/version/settings and explain disagreements, do not force agreement. Independent execution and surveyed validation are still required.

## Historical imagery
Use Tailte Éireann GeoHive (https://tailte.ie/services/geohive/) or licensed MapGenie imagery. Compare the same shoreline indicator at known capture dates, in a common CRS, after checking registration error, tide, season and resolution. Use the comparison register; do not scrape or redistribute imagery without permission.
