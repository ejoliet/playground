import csv
import re
from decimal import Decimal as D
from pathlib import Path
from statistics import mean, median

def table(block, keys):
    data = {}
    for row in csv.reader(block.splitlines()[2:]):
        key = row[0] if keys == 1 else tuple(map(int, row[:keys]))
        data[key] = tuple(map(D, row[keys:]))
    return data

gaia, times, layout, static, claims = Path('packet.txt').read_text().strip().split('\n\n')
g = table(gaia, 1)
z = table(times, 1)
l = table(layout, 1)
v = table(static, 3)
s, f = z['scattered'], z['full']
def ratio(probes):
    return v[20, 1, probes][0] / v[20, 8, probes][0]

values = [
    s[1], median(s)/median(f), mean(f), l['512'][0],
    g['exact'][0], v[20,8,16][2], v[20,1,256][1]/v[20,8,256][1], mean(s),
    100*g['exact'][1]/sum(g['exact']), l['256'][4], l['128'][2],
    100*l['256'][2]/l['256'][4], v[0,1,64][1], l['1024'][3],
    v[0,8,256][1], v[20,1,256][0], g['rounded'][1], f[3],
    100*g['exact'][0]/sum(row[0] for row in g.values()),
    mean(a/b for a,b in zip(s,f)), 100*l['128'][0]/l['128'][1],
    100*(l['8192'][2]-l['128'][2])/l['8192'][2],
    mean(ratio(p) for p in (16,64,256)), ratio(64)
]
votes = []
for claim, value in zip(claims.splitlines()[1:], values, strict=True):
    target = D(re.findall(r'\d+(?:\.\d+)?', claim.split('%')[0])[-1])
    result = value.quantize(target)
    print(claim[:2], result, target)
    votes.append('T' if target == result else 'F')
print(''.join(votes))
