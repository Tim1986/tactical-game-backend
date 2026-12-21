import json,glob,os,statistics as st
O='/Users/timot/Claude/backend/sim_out/2026-12-21b/'
old={}
for c in ['lantern','goblinopolis','moonberry','sealeddeep','unlitbeacon']:
    d=json.load(open(f'/Users/timot/Claude/backend/sim_out/2026-12-21/{c}_merged.json'))
    for r in d['rows']: old[(c,r['encounter'],r['difficulty'])]=[b['winRate'] for b in r['builds']]
rows=[]
for f in sorted(glob.glob(O+'*_e*.json')):
    d=json.load(open(f))
    for r in d['rows']:
        w=[b['winRate'] for b in r['builds']]
        k=(r['campaign'],r['encounter'],r['difficulty'])
        n=len(w); m=st.mean(w); md=st.median(w); wall=sum(1 for x in w if x<=0.2)/n; ez=sum(1 for x in w if x>=0.9)/n
        o=old.get(k); om=st.mean(o)*100 if o else float('nan'); on=len(o) if o else 0
        # SE of mean across builds
        se=st.pstdev(w)/n**0.5*100
        rows.append((k,n,m*100,se,md*100,wall*100,ez*100,om,on))
for k,n,m,se,md,wall,ez,om,on in rows:
    print(f"{k[0]:13s}{k[1]:4s}{k[2]:10s} n={n} mean {m:5.1f} +-{se:3.1f}  med {md:4.0f}  <=20%: {wall:3.0f}%  >=90%: {ez:3.0f}%   | was {om:5.1f} (n={on})")
