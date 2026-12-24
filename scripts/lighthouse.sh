#!/usr/bin/env bash
# Lighthouse for every page, desktop + mobile (mobile = simulated 4x CPU throttle) -> data/lighthouse/*.json
export MSYS_NO_PATHCONV=1
export CHROME_PATH="${CHROME_PATH:-C:/Program Files/Google/Chrome/Application/chrome.exe}"
rm -f data/lighthouse/*.json; mkdir -p data/lighthouse
for p in home:/ app:/app proof:/proof docs:/docs download:/download status:/status admin:/admin; do
  n=${p%%:*}; u=${p#*:}
  npx lighthouse "http://127.0.0.1:5730$u" --quiet --chrome-flags="--headless=new" --output=json --output-path="data/lighthouse/$n-mobile.json" || echo "fail $n mobile"
  npx lighthouse "http://127.0.0.1:5730$u" --quiet --preset=desktop --chrome-flags="--headless=new" --output=json --output-path="data/lighthouse/$n-desktop.json" || echo "fail $n desktop"
done
node -e '
const fs=require("fs");for(const f of fs.readdirSync("data/lighthouse").filter(f=>f.endsWith(".json")).sort()){const j=JSON.parse(fs.readFileSync("data/lighthouse/"+f));const c=j.categories;console.log(f.padEnd(22),["performance","accessibility","best-practices","seo"].map(k=>k.slice(0,4)+" "+Math.round(c[k].score*100)).join("  "),"TBT",Math.round(j.audits["total-blocking-time"].numericValue)+"ms","CLS",j.audits["cumulative-layout-shift"].numericValue.toFixed(3),"LCP",Math.round(j.audits["largest-contentful-paint"].numericValue)+"ms")}'
