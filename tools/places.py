"""Makes server/places.json.gz: Zimbabwean businesses with a Facebook page, so an owner can find theirs by name.
Source: Overture Maps places (open data, CDLA-Permissive-2.0). Run it again now and then with a newer release:
  pip install duckdb && python3 tools/places.py 2026-12-16.0
"""
import duckdb, gzip, json, os, re, sys
c = duckdb.connect(sys.argv[2] if len(sys.argv) > 2 else ':memory:')
if len(sys.argv) <= 2:
    c.execute("install httpfs;load httpfs;set s3_region='us-west-2';set memory_limit='1500MB'")
    c.execute(f"""create table p as select names.primary as name, coalesce(basic_category,'') cat, confidence, socials, addresses[1].freeform addr, addresses[1].locality town, addresses[1].country country
      from read_parquet('s3://overturemaps-us-west-2/release/{sys.argv[1]}/theme=places/type=place/*', hive_partitioning=1)
      where bbox.xmin between 25.2 and 33.1 and bbox.ymin between -22.45 and -15.6""")
KIND = {'laundry_service': 'laundry', 'dry_cleaner': 'laundry', 'laundromat': 'laundry', 'gym': 'gym'}
rows, seen = [], set()
for name, cat, socials, addr, town in c.execute("select name,cat,socials,addr,town from p where country='ZW' and socials is not null order by confidence desc, name").fetchall():
    m = next((m for m in (re.fullmatch(r'https://www\.facebook\.com/(\d{5,20})', s) for s in socials) if m), None)
    if not name or not m or m[1] in seen: continue
    seen.add(m[1]); rows.append([m[1], name.strip()[:100], ', '.join(x.strip(' ,') for x in (addr, town) if x and x.strip(' ,'))[:140], KIND.get(cat, '')])
out = os.path.join(os.path.dirname(__file__), '..', 'server', 'places.json.gz')
with gzip.GzipFile(out, 'wb', mtime=0) as f: f.write(json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode())
print(len(rows), 'businesses,', os.path.getsize(out) // 1024, 'KB')
