// Reads the last 30 days of visits from Cloudflare Web Analytics and writes stats.json.
// Needs CF_API_TOKEN (Account Analytics: Read) and CF_ACCOUNT_ID. Leaves stats.json alone on any error.
import { writeFileSync } from 'node:fs';
const { CF_API_TOKEN: t, CF_ACCOUNT_ID: a } = process.env;
const SITE = 'c5f5cc43ec2646579b823254faf6982c';
if (!t || !a) { console.log('No Cloudflare secrets set; skipping.'); process.exit(0); }
const to = new Date(), from = new Date(Date.now() - 30 * 864e5);
const q = `query($a:String!,$s:String!,$f:Time!,$t:Time!){viewer{accounts(filter:{accountTag:$a}){rumPageloadEventsAdaptiveGroups(limit:1,filter:{siteTag:$s,datetime_geq:$f,datetime_leq:$t}){sum{visits}}}}}`;
const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ query: q, variables: { a, s: SITE, f: from.toISOString(), t: to.toISOString() } }) });
const j = await r.json();
const g = j?.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups?.[0];
if (!g) { console.log('No data:', JSON.stringify(j.errors || j).slice(0, 300)); process.exit(0); }
writeFileSync('stats.json', JSON.stringify({ visits30: g.sum.visits, updated: to.toISOString().slice(0, 10) }) + '\n');
console.log('visits30', g.sum.visits);
