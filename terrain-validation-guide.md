# Independent terrain elevation validation

Status: pending independent surveyed points. The 2011 OPW terrain publication is not a validated flood model.

Use the CSV template and survey stable open-ground locations spanning elevation and slope, avoiding buildings, water and recently modified ground. Obtain independent benchmark or survey-grade GNSS/total-station/levelling heights tied to Malin Head. Record coordinates in EPSG:2157, survey date, method, source and vertical uncertainty. Do not use phone GPS altitude, geoid-uncorrected ellipsoidal heights or another extract from the same DTM. Do not trespass. Keep private coordinates and survey results out of the public repository unless approved.

Run:
```
python scripts/validate-terrain-survey.py your-survey.csv --grid 5m --output validation-5m.json
python scripts/validate-terrain-survey.py your-survey.csv --grid 20m --output validation-20m.json
```

The report contains nearest-cell elevation residuals (DTM minus survey), bias, MAE, RMSE, median and exclusions. Compare equivalent locations and dates; evaluate outliers and uncertainty before drawing conclusions. A single point or clustered sample cannot certify grid accuracy. The report never automatically declares a dataset validated.
