"""Pastes each page view onto its window screenshot (see ui-shots.spec.ts)."""
import json, sys, pathlib
from PIL import Image
folder = pathlib.Path(sys.argv[1])
for view in sorted(folder.glob('*.view*.png')):
    name = view.name.split('.view')[0]
    base_path = folder / f'{name}.png'
    pos = json.loads(view.with_suffix('.json').read_text())
    base = Image.open(base_path).convert('RGB')
    base.paste(Image.open(view).convert('RGB'), (round(pos['x']), round(pos['y'])))
    base.save(base_path)
    view.unlink(); view.with_suffix('.json').unlink()
print('joined')
