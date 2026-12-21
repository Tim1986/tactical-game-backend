import json,sys,re,collections
for f in sys.argv[1:]:
    r=json.load(open(f))['rows'][0]; c=collections.defaultdict(lambda:[0,0])
    for b in r['builds']:
        w=b['winRate']<=0.2
        for k in set(re.findall(r'(\w+)\(',b['label'])): c[k][0]+=w; c[k][1]+=1
    print(r['difficulty'], ' '.join(f"{k}:{100*w/n:.0f}%" for k,(w,n) in sorted(c.items())))
