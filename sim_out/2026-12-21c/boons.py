import json,sys,re,collections,statistics as s
r=json.load(open(sys.argv[1]))['rows'][0]; g=collections.defaultdict(list)
for b in r['builds']:
    m=re.search(r'\[(.*)\]$',b['label']); g[m.group(1) if m else '-'].append(b['winRate'])
for k,v in sorted(g.items()): print(f"{k:45} n={len(v):3} mean {100*s.mean(v):5.1f}")
