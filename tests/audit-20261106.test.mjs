import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const read=name=>fs.readFileSync(new URL("../"+name,import.meta.url),"utf8");
const packageVersion=JSON.parse(read("package.json")).version;
const admin=read("admin.html"),sw=read("service-worker.js"),app=read("app.js");
const status=read("status.js"),index=read("index.html"),downloads=read("downloads.js");
assert.match(packageVersion,/^\d+\.\d+\.\d+$/); // Release version is checked against admin, not pinned to an old patch.
assert.match(admin,new RegExp("Admin interface "+packageVersion.replaceAll(".","\\.")));
assert.match(sw,/const CACHE_NAME = "parknacross-v38-4-\d+-[a-z0-9-]+"/);
assert.match(app,/firstValidSoilEpoch/);
assert.match(app,/A normal gateway packet without soil fields is not evidence/);
assert.match(status,/A recent successful soil sensor receipt remains valid/);
assert.match(index,/Jump to weather information/);
assert.match(index,/href="#soilPanel"/);
// Actual saved date coverage replaces theoretical row estimates (21a9d4d).
assert.match(downloads,/async function loadCardCoverage\(/);
assert.match(downloads,/\/export-preview\?/);
assert.match(downloads,/data\.first_epoch/);
assert.match(downloads,/data\.last_epoch/);
assert.match(downloads,/No saved observations in this period/);
for(const path of ["app.js","status.js","downloads.js","service-worker.js"]){
  assert.doesNotThrow(()=>new vm.Script(read(path),{filename:path}),path+" must parse");
}
console.log("PASS: v"+packageVersion+" audit fixes, version parity, and JavaScript syntax");
