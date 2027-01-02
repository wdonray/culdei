import zipfile,csv,json,statistics,collections,io
pool=json.load(open('/home/hatch/workspace/culdei-validation-clone/data/pool-evidence.json'))
counties={c[0]:c for c in pool['counties']}
vals=collections.defaultdict(list); rows=kept=0
with zipfile.ZipFile('/home/hatch/.cache/culdei-validation/hmda2025.zip') as z:
 with z.open(z.namelist()[0]) as f:
  r=csv.DictReader(io.TextIOWrapper(f,encoding='utf-8',newline=''))
  print([c for c in r.fieldnames if c in ('property_value','loan_purpose','action_taken','county_code','occupancy_type','total_units','construction_method','lien_status','business_or_commercial_purpose')])
  for row in r:
   rows+=1
   if row['action_taken']!='1' or row['loan_purpose']!='1' or row['occupancy_type']!='1' or row['total_units']!='1' or row['construction_method']!='1' or row['lien_status']!='1' or row['business_or_commercial_purpose']!='2': continue
   try: v=float(row['property_value'])
   except: continue
   if v<=10000 or row['county_code'] not in counties: continue
   vals[row['county_code']].append(v); kept+=1
print('rows',rows,'kept',kept,'counties',len(vals))
obs=[]
for fips,v in vals.items():
 if len(v)<50: continue
 c=counties[fips]
 obs.append({'geographyId':fips,'modelledCents':c[7],'heldOutMedianCents':int(statistics.median(v)*100),'transactionCount':len(v),'tuningSet':False,'relativeMoeBps':c[5],'state':c[3]})
print('obs',len(obs))
s=sorted((o['modelledCents']/o['heldOutMedianCents']-1)*100 for o in obs); a=sorted(abs(x) for x in s)
print('signed',round(statistics.median(s),2),'medabs',round(statistics.median(a),2),'p90',round(a[int(len(a)*.9)-1],2),'w10',round(sum(x<=10 for x in a)/len(a)*100,1),'w20',round(sum(x<=20 for x in a)/len(a)*100,1))
json.dump(obs,open('/tmp/hmda-obs.json','w'))
