# North Wexford terrain screening — research workflow (not a flood model)

Status: not yet run on a verified local elevation dataset. No susceptibility classification, flood extent or predicted depth is published. This workflow is for GIS training and subsequent validation, not property, emergency or planning decisions.

## 1. Data preparation
- Study area: Gorey, Courtown, Riverchapel, Ardamine, Poulshone and Cahore. Include the upstream contributing catchments rather than clipping the model at the website viewport.
- Obtain the **numeric bare-earth DTM**, not a hillshade or DSM, from https://data.gov.ie/dataset/open-topographic-lidar-data. The public 2 m coastal hillshade is a visual aid only (2006–07 capture); check tile coverage, resolution, vertical datum and licence individually before using the numeric grids.
- Record provider, file names, capture date, resolution, horizontal CRS, vertical datum, NoData, licence and any known vertical accuracy. Use Irish Transverse Mercator EPSG:2157 in metres; harmonise vertical datums before any comparison. Do not mix gauge zero with terrain elevations.
- Load data in QGIS; merge compatible DTM tiles using GDAL Merge, with explicit NoData. Reproject if required using Warp, retaining resolution and checking alignment. Mask sea/invalid cells; preserve drainage catchment boundaries, and do not interpolate missing coverage.
- Reference EPA watercourse and catchment layers from https://gis.epa.ie/; consult OPW official flood maps and past flood records at https://www.floodinfo.ie/ separately, respecting their licensing.

## 2. Generate research layers in QGIS (Processing Toolbox)
1. Use GDAL Slope on the DTM (degrees, horizontal/vertical units both metres) and Hillshade for interpretation.
2. Run GRASS r.fill.dir on the DTM to generate a depression-filled surface and drainage directions. Compare the filled surface to original DTM using Raster Calculator: filled minus original, with NoData retained. This is potential depression depth in the terrain, **not flood depth**. Inspect the depressions for artefacts from bridges, culverts, vegetation and survey seams.
3. Run GRASS r.watershed on a suitably conditioned DTM for flow accumulation and drainage direction. Keep edge-affected or negative accumulation values flagged as incomplete. Record the flow routing method (single or multiple flow direction), cell area, resolution and all processing options. Convert valid accumulation counts to contributing area where appropriate (cell count × cell area).
4. Inspect high-contributing-area routes, low gradients and terrain depressions together. Do not use an arbitrary elevation threshold as a flood boundary or create a high/medium/low flood rating. Test sensitivity to resolution and conditioning choices. Document changes to drainage structures separately; do not assume a culvert works.
5. Save research GeoTIFFs, processing log, CRS and metadata locally. Do not upload unpublished raw surveys or derived maps until licensing, coverage and validation are checked.

## 3. Field validation with QGIS/QField
- Use flood-field-survey.csv as a blank schema. Import into QGIS as delimited text, X=longitude, Y=latitude, EPSG:4326; save as an editable point GeoPackage (or create an empty point layer using the same fields) and package with QFieldSync for offline collection.
- Collect both wet and dry comparison sites across predicted accumulation features and other terrain. Record time, GPS accuracy, observation type, water presence, estimated depth only if safely observable, recent rainfall context, public-access location, notes and photo reference. No need to enter water, private land or unsafe roads. Do not publish identifying photos or private property coordinates without permission.
- Record "not observed" separately from "dry"; the absence of standing water on one visit does not prove a site cannot flood. Repeat observations in different weather after conditions are safe.
- Compare independent documented historical events and survey observations against candidate terrain features. Keep training/validation observations separate; quantify coverage, agreement, false positives/negatives and uncertainty. Locality-level historical markers are not precise validation coordinates.
- Review with a suitably qualified hydrologist or flood-risk professional before public susceptibility classes or interpretation. A terrain-only model omits drainage capacity, runoff, soil, tides, storm surge, river hydraulics and flood defences.

## 4. Publication gate
Only publish after numerical DTM coverage, provenance, licences, test results and limitations have been reviewed. Label derived layers experimental and dated, provide methodology and source attribution. Never imply official flood predictions or safe/unsafe properties. Keep official OPW maps and Met Éireann warnings prominent.

GSI attribution: Contains Irish Public Sector Data (Geological Survey Ireland) licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence, subject to individual dataset terms. OPW source: waterlevel.ie, CC BY 4.0 and disclaimer https://waterlevel.ie/disclaimer/.


## Browser terrain workbench (Parknacross Weather)
Open https://parknacrossweather.ie/flood.html and expand Experimental terrain analysis tools. Pan the map and use Find OPW LiDAR at map centre to query the GSI coastal coverage catalogue (FeatureServer layer 3). The query does not guarantee local coverage and does not download the data automatically; use its official tile link or the GSI catalogue. Unzip the downloaded numeric bare-earth DTM, not hillshade or DSM. Check the licence, resolution, capture date and vertical datum before import. Mask water and missing cells in QGIS; export a north-up, pixel-area, single-band GeoTIFF in EPSG:2157 or an ESRI ASCII grid in that CRS. Crop to a maximum of 1,048,576 cells, 2048 cells per axis and 50 MB. ASCII grids require manual CRS confirmation. Record the source vertical datum in the form. Files and derived layers are processed locally in the browser and not stored or published.

The workbench uses central-difference slope (degrees), priority-flood depression filling (8-neighbour adjacency, boundary and NoData-adjacent cells treated as outlets), filled-minus-original depression depth and acyclic single-flow routing using the steepest earlier lower neighbour or priority-flood parent on flats. Accumulation is the total contributing area within the imported grid, including the cell itself; tile boundaries or missing data truncate upstream contributions. It is not equivalent to a catchment-scale calibrated hydraulic analysis. The profile samples a straight line in ITM at cell spacing or coarser if capped at 1024 samples; missing values are not interpolated. The map display is resampled to at most 512 pixels per axis in Web Mercator; cell inspection uses the original grid. The browser does not verify the vertical datum or DTM provenance. Do not compare heights directly with OPW gauge zero.

Synthetic unit tests cover depression depth, slope, NoData, cell sampling and area conservation; they do not establish local model validity. Local DTM files, coverage, browser library loading and map rendering have not been independently verified. No local numerical terrain product has been published.
