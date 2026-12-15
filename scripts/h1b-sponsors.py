#!/usr/bin/env python3
"""
Refresh config/h1b.yaml: H-1B Labor Condition Application (LCA) filings per company, from h1bdata.info
(a public mirror of US Department of Labor disclosure data). Run by hand every month or two:

    python3 scripts/h1b-sponsors.py

Each company is matched by the employer-name prefix in EMPLOYER below (the legal name on its filings).
An LCA is the filing an employer makes before sponsoring an H-1B: it shows the company sponsors, not
that every role does. Only the last complete year is used: the mirror's current-year numbers are unreliable.
"""
import concurrent.futures as cf, datetime, re, time, urllib.parse, urllib.request, pathlib

EMPLOYER = {
  'nvidia': 'Nvidia Corporation', 'google': 'Google LLC', 'apple': 'Apple Inc', 'microsoft': 'Microsoft Corporation',
  'amazon': 'Amazon', 'broadcom': 'Broadcom', 'tesla': 'Tesla', 'meta': 'Meta Platforms', 'jpmorgan-chase': 'JPMorgan Chase',
  'micron': 'Micron Technology', 'amd': 'Advanced Micro Devices', 'visa': 'Visa', 'intel': 'Intel Corporation',
  'johnson-and-johnson': 'Johnson & Johnson', 'oracle': 'Oracle America', 'costco': 'Costco Wholesale', 'cisco': 'Cisco Systems',
  'mastercard': 'Mastercard', 'caterpillar': 'Caterpillar', 'chevron': 'Chevron', 'netflix': 'Netflix', 'bank-of-america': 'Bank of America',
  'lam-research': 'Lam Research', 'unitedhealth-group': 'Optum', 'coca-cola': 'Coca-Cola', 'applied-materials': 'Applied Materials',
  'procter-and-gamble': 'Procter & Gamble', 'palantir': 'Palantir Technologies', 'morgan-stanley': 'Morgan Stanley', 'ge-aerospace': 'GE Aerospace',
  'home-depot': 'Home Depot', 'goldman-sachs': 'Goldman Sachs', 'philip-morris-international': 'Philip Morris', 'merck': 'Merck',
  'texas-instruments': 'Texas Instruments', 'ge-vernova': 'GE Vernova', 'kla': 'KLA Corporation', 'rtx': 'Raytheon', 'linde': 'Linde',
  'wells-fargo': 'Wells Fargo', 'qualcomm': 'Qualcomm', 'citigroup': 'Citigroup', 'american-express': 'American Express', 'ibm': 'International Business Machines',
  'salesforce': 'Salesforce', 'adobe': 'Adobe', 'uber': 'Uber Technologies', 'airbnb': 'Airbnb', 'snowflake': 'Snowflake', 'servicenow': 'ServiceNow',
  'workday': 'Workday', 'intuit': 'Intuit', 'paypal': 'PayPal', 'block': 'Block Inc', 'pinterest': 'Pinterest', 'snap': 'Snap Inc',
  'doordash': 'DoorDash', 'lyft': 'Lyft', 'coinbase': 'Coinbase', 'robinhood': 'Robinhood', 'dropbox': 'Dropbox', 'crowdstrike': 'CrowdStrike',
  'palo-alto-networks': 'Palo Alto Networks', 'datadog': 'Datadog', 'cloudflare': 'Cloudflare', 'mongodb': 'MongoDB', 'reddit': 'Reddit',
  'roblox': 'Roblox', 'figma': 'Figma', 'instacart': 'Maplebear', 'zoom': 'Zoom', 'tiktok': 'TikTok', 'openai': 'OpenAI', 'anthropic': 'Anthropic',
  'stripe': 'Stripe', 'databricks': 'Databricks', 'spacex': 'Space Exploration Technologies', 'anduril': 'Anduril', 'scale-ai': 'Scale AI',
  'ramp': 'Ramp Business', 'rippling': 'People Center', 'perplexity': 'Perplexity', 'plaid': 'Plaid', 'notion': 'Notion Labs', 'discord': 'Discord',
  'epic-games': 'Epic Games',
  # Added 2026-12-10 (H-1B sponsors)
  'pwc': 'PricewaterhouseCoopers Advisory', 'general-motors': 'General Motors', 'capital-one': 'Capital One Services', 'ebay': 'eBay Inc',
  'lucid-motors': 'Lucid USA', 'expedia': 'Expedia', 'zoox': 'Zoox', 'marvell': 'Marvell Semiconductor', 'bristol-myers-squibb': 'Bristol-Myers Squibb',
  'hp': 'HP Inc', 'sofi': 'Social Finance', 'zscaler': 'Zscaler', 'rubrik': 'Rubrik', 'point72': 'Point72', 'okta': 'Okta', 'chime': 'Chime Financial',
  'riot-games': 'Riot Games', 'affirm': 'Affirm', 'abbott': 'Abbott Laboratories', 'verkada': 'Verkada', 'peloton': 'Peloton', 'jane-street': 'Jane Street',
  'gusto': 'Gusto', 'twitch': 'Twitch', 'akuna-capital': 'Akuna Capital', 'duolingo': 'Duolingo', 'asana': 'Asana', 'nuro': 'Nuro', 'nextdoor': 'Nextdoor',
  'flexport': 'Flexport', 'ripple': 'Ripple Labs', 'amplitude': 'Amplitude', 'elastic': 'Elasticsearch', 'brex': 'Brex', 'toast': 'Toast Inc',
  'whoop': 'Whoop', 'together-ai': 'Together Computer', 'squarespace': 'Squarespace', 'faire': 'Faire Wholesale', 'flatiron-health': 'Flatiron Health',
  'airtable': 'Formagrid', 'decagon': 'Decagon', 'sierra': 'Sierra Technologies', 'abridge': 'Abridge',
}

def count(employer: str, year: int) -> int:
    url = f'https://h1bdata.info/index.php?em={urllib.parse.quote_plus(employer)}&job=&city=&year={year}'
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (compatible; UpstreamBot/1.0; +https://upstreamjobs.org/about/#bot)'})
            html = urllib.request.urlopen(req, timeout=120).read().decode('utf8', 'replace')
            return html.count('details.php?id=')
        except Exception:
            time.sleep(3 * (attempt + 1))
    return -1

def main():
    year = datetime.date.today().year - 1
    jobs = [(slug, emp, year) for slug, emp in EMPLOYER.items()]
    res = {}
    with cf.ThreadPoolExecutor(3) as ex:
        for (slug, emp, y), n in zip(jobs, ex.map(lambda j: count(j[1], j[2]), jobs)):
            res[slug] = n
    today = datetime.date.today().isoformat()
    lines = [
        '# H-1B LCA filings per company, from h1bdata.info (US Department of Labor disclosure data).',
        f'# Generated {today} by scripts/h1b-sponsors.py. -1 = lookup failed. Under 10 filings shows no badge (unknown, not "no").',
        '# An LCA shows the company files for H-1B workers; it does not mean every role is open to sponsorship.',
        f'asOf: "{today}"', f'year: {year}', 'companies:',
    ]
    for slug in EMPLOYER:
        lines.append(f'  {slug}: {{ employer: "{EMPLOYER[slug]}", filings: {res[slug]} }}')
    pathlib.Path(__file__).resolve().parent.parent.joinpath('config/h1b.yaml').write_text('\n'.join(lines) + '\n')
    failed = [s for s in res if res[s] < 0]
    print(f'wrote config/h1b.yaml ({len(res)} companies, {len(failed)} failed lookups: {failed})')

if __name__ == '__main__':
    main()
