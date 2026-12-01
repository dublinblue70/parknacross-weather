# Release and verification procedure

The gated Pages deployment workflow calls the regression suite and deploys only if both its jobs pass. It is manual and restricted to main. It does not change repository Pages settings or branch rules automatically. If Pages still publishes directly from a branch, that route bypasses this gate. To enforce the gate, repository owner must open Settings > Pages, choose GitHub Actions as the source, then run Gated website deployment. Verify the custom domain remains correct. Optionally require the regression jobs in a main branch ruleset and use pull requests. Do not remove the working Pages route until the new configuration is confirmed.

Check Actions for actual completed results; missing status is unknown, not a pass. Review failed job logs before publishing.

## Android acceptance
Open the existing installed Parknacross Weather app, without clearing site storage. Station > notification persistence diagnostics: note saved choice and backup availability. Close/reopen after a version update, confirm enabled choice and alert thresholds remain. If background alerts are enabled, check delivery separately; a local test alone is not proof of push delivery. On Environmental GIS, choose 5 m Parknacross detail, reload, check the loaded message and visible elevation overlay, then try drainage and upstream catchment mode. Send the exact failure message if either fails.

## Terrain extension
Run Stage 5 m coastal terrain extension in Actions. Download its staged artifact, inspect coverage and NoData in both north/south tiles, source provenance and overlap against the existing grid. Never label staged manifests as published without review. The routing grids are independent and cannot delineate complete cross-tile catchments.
