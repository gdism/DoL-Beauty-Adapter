# Run from tool with the directory of verified official PNG indexes.
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
base = Path('versions/delivery')
changes = json.loads((base / 'changes.json').read_text(encoding='utf8'))
paths = set()
for recipe in changes['recipes']:
    paths.update(recipe['inputs'])
    paths.update(o['path'] for o in recipe['outputs'])
for source, target, *_ in changes['migrations']['rows']:
    paths.update((source, target))
builds = ['v0.4.5.3-0453', *changes['migrations']['builds']]
versions = list(dict.fromkeys(b.split('-')[0][1:] for b in builds))
rows = {}
for build in builds:
    bit = 1 << versions.index(build.split('-')[0][1:])
    data = json.loads((root / (build.split('-')[-1]+'.json')).read_text(encoding='utf8'))
    for path in paths.intersection(data['idx']):
        shape = 'x'.join(map(str, data['idx'][path]))
        masks = rows.setdefault(path, {})
        masks[shape] = masks.get(shape, 0) | bit
with (base / 'features.json').open('w', encoding='utf8', newline='\n') as out:
    json.dump(dict(versions=versions, rows=rows), out, sort_keys=True, separators=(',', ':'))
    out.write('\n')
