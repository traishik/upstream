#!/bin/bash
# Daily site numbers for the evening report. Usage: scripts/daily-analytics.sh [YYYY-MM-DD]  (default: today, UTC day)
# "Real" visitors = 2+ events or any action (filter, search, apply…). Single-hit visitors are almost all bots.
cd "$(dirname "$0")/.." || exit 1
export PATH="$HOME/.local/node/bin:$HOME/.local/bin:$PATH"
D=${1:-$(date -u +%F)}
W=$(date -u -v-6d -j -f %F "$D" +%F 2>/dev/null || date -u -d "$D -6 days" +%F)
q(){ echo "## $1"; npx wrangler d1 execute upstream --remote --json --command "$2" 2>/dev/null | python3 -c 'import json,sys
for r in json.load(sys.stdin)[0]["results"]: print("  " + ", ".join(f"{k}={v}" for k,v in r.items()))'; }
REAL="SELECT vid FROM events WHERE day='$D' GROUP BY vid HAVING COUNT(*)>=2 OR SUM(event!='page_view')>0"
echo "# Upstream analytics for $D (UTC day), 7-day window from $W"
q "Today: all visitor ids, real visitors, events, apply clicks, searches, filters, saves" "SELECT COUNT(DISTINCT vid) all_ids, (SELECT COUNT(*) FROM ($REAL)) real_visitors, COUNT(*) events, SUM(event='apply_click') apply_clicks, SUM(event='search') searches, SUM(event='filter') filters, SUM(event='save') saves FROM events WHERE day='$D'"
q "Last 7 days, real visitors and apply clicks per day" "SELECT day, COUNT(DISTINCT CASE WHEN n>=2 OR acts>0 THEN vid END) real, SUM(ap) apply_clicks FROM (SELECT day, vid, COUNT(*) n, SUM(event!='page_view') acts, SUM(event='apply_click') ap FROM events WHERE day>='$W' AND day<='$D' GROUP BY day, vid) GROUP BY day ORDER BY day"
q "Referrers today (real visitors)" "SELECT ref, COUNT(DISTINCT vid) n FROM events WHERE day='$D' AND ref!='' AND ref IS NOT NULL AND vid IN ($REAL) GROUP BY ref ORDER BY n DESC LIMIT 10"
q "Landing pages today (real visitors)" "SELECT path, COUNT(DISTINCT vid) n FROM events WHERE day='$D' AND event='page_view' AND vid IN ($REAL) GROUP BY path ORDER BY n DESC LIMIT 10"
q "Apply clicks by company today" "SELECT json_extract(props,'\$.company') company, COUNT(*) n FROM events WHERE day='$D' AND event='apply_click' GROUP BY company ORDER BY n DESC LIMIT 10"
q "Searches today" "SELECT json_extract(props,'\$.q') q, json_extract(props,'\$.results') results FROM events WHERE day='$D' AND event='search' LIMIT 25"
q "Filters today" "SELECT json_extract(props,'\$.key') k, json_extract(props,'\$.value') v, COUNT(*) n FROM events WHERE day='$D' AND event='filter' GROUP BY k, v ORDER BY n DESC LIMIT 12"
q "Devices today (real visitors)" "SELECT device, COUNT(DISTINCT vid) n FROM events WHERE day='$D' AND vid IN ($REAL) GROUP BY device"
q "Bot-like single hits today by page" "SELECT path, COUNT(*) n FROM (SELECT vid, MIN(path) path FROM events WHERE day='$D' GROUP BY vid HAVING COUNT(*)=1 AND SUM(event!='page_view')=0) GROUP BY path ORDER BY n DESC LIMIT 5"
q "Accounts and community (all time)" "SELECT (SELECT COUNT(*) FROM users) users, (SELECT SUM(newsletter) FROM users) weekly_email, (SELECT COUNT(*) FROM saved_jobs) saved, (SELECT COUNT(*) FROM feedback) feedback, (SELECT COUNT(*) FROM insider_notes) insider_notes"
echo "## Latest refresh"
{ curl -sf https://upstreamjobs.org/data/run-report.json || curl -sf --resolve upstreamjobs.org:443:104.21.7.72 https://upstreamjobs.org/data/run-report.json; } | python3 -c 'import json,sys
r=json.load(sys.stdin); t=r["totals"]
print("  finished {} UTC in {} min: {} live, +{}/-{}, {} dead links caught".format(r["finishedAt"], r["durationSec"]//60, t["published"], t["added"], t["removed"], t["deadLinksCaught"]))
bad=[(c["slug"],c.get("error","")[:90]) for c in r["companies"] if c.get("status") in ("dropped","failing","error","stale")]
print("  companies with problems:", bad or "none")'
