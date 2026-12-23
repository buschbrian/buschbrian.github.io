
"""Download the catalogs, volcano list and relief.

Usage: python fetch_sources.py PLACE DATA_DIR. The window comes from region.mjs in PLACE.

fetch_events.py and prepare_cards.py download the rest."""
import concurrent.futures as cf, json, sys, time, urllib.request
from pathlib import Path
from window import Frame
place,src=Path(sys.argv[1]),Path(sys.argv[2])
region=json.loads((place/'region.mjs').read_text(encoding='utf-8').split('export default',1)[1])
W,E,S,N=Frame(region).box
LEAST=region.get('least',4.5)
def get(u,path,tries=5):
    path.parent.mkdir(parents=True,exist_ok=True)
    if path.exists() and path.stat().st_size: return
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'map-data-prep'}),timeout=600) as r: d=r.read()
            path.write_bytes(d); return
        except Exception as e: err=e; time.sleep(3+4*k)
    print('FAILED',u,err)
box=f'minlongitude={W:g}&maxlongitude={E:g}&minlatitude={S:g}&maxlatitude={N:g}'
base=f'https://earthquake.usgs.gov/fdsnws/event/1/query?eventtype=earthquake&minmagnitude={LEAST}&orderby=time-asc&'
jobs=[(base+f'format={f}&starttime={y}-01-01&endtime={y+1}-01-01&{box}',src/d/f'{y}.{x}') for y in range(2000,2026) for f,d,x in (('geojson','usgs','geojson'),('csv','usgs_csv','csv'))]
gvp='https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?service=WFS&version=1.0.0&request=GetFeature&outputFormat=application/json&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_'
jobs+=[(gvp+'Volcanoes',src/'gvp/volcanoes.json')]
jobs+=[(f'https://www.gmrt.org/services/GridServer?west={W-.1}&east={E+.1}&south={S-.1}&north={N+.1}&layer=topo&format=esriascii&mresolution=600',src/'gmrt/gmrt.asc')]
with cf.ThreadPoolExecutor(4) as p: list(p.map(lambda j:get(*j),jobs))
(src/'usgs/retrieval_time_utc.txt').write_text(time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime()))
ids=[];n=0;st={};mt={}
for y in range(2000,2026):
    d=json.loads((src/'usgs'/f'{y}.geojson').read_text(encoding='utf8'))
    for f in d['features']:
        p=f['properties'];n+=1;st[p['status']]=st.get(p['status'],0)+1;mt[p['magType']]=mt.get(p['magType'],0)+1
        if p['mag']>=5.95: ids.append(f['id'])
print('quakes',n,st,mt,'M6',len(ids))
ids+=region.get('history',[])
jobs=[(f'https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventid={i}',src/'mt'/f'{i}.json') for i in ids]
with cf.ThreadPoolExecutor(4) as p: list(p.map(lambda j:get(*j),jobs))
print('mt files',len(list((src/'mt').glob('*.json'))))
for p in sorted(src.rglob('*')):
    if p.is_file() and p.parent.name in('gvp','gmrt'): print(p.name,p.stat().st_size)
print(open(src/'gmrt/gmrt.asc').read(300))
