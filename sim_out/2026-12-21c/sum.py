import json,sys,glob,os,statistics as s
for f in sorted(glob.glob(sys.argv[1]+'/*.json')):
    r=json.load(open(f))['rows'][0]; w=[b['winRate'] for b in r['builds']]
    print(f"{r['campaign']:13} {r['encounter']:4} {r['difficulty']:9} mean {100*s.mean(w):5.1f} med {100*s.median(w):4.0f} walled {100*sum(x<=0.2 for x in w)/len(w):3.0f}%")
