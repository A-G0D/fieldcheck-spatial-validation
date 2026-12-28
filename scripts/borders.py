"""Optional context layer regeneration. Requires pyshp 2.3.1."""
import shapefile
import json
import sys
import hashlib
from pathlib import Path

archive = Path(sys.argv[1])
assert hashlib.sha256(archive.read_bytes()).hexdigest() == "61f79e6705e62a55d6bcf698394295a589af5e24a4b2684c6519dd35c1300bf6"
regions = ("Vermont", "New Hampshire", "Massachusetts", "Rhode Island", "Maine", "Connecticut")
result = {}
for record in shapefile.Reader(str(archive)).iterShapeRecords():
    name = record.record.name
    if name not in regions + ("New York", "New Jersey", "Québec", "New Brunswick", "Nova Scotia", "Pennsylvania", "Ontario"):
        continue
    rings = []
    for ring in record.shape.parts and list(record.shape.__geo_interface__["coordinates"]):
        # Normalize polygon and multipolygon shapes and retain nearby rings.
        for part in ([ring] if isinstance(ring[0][0], float) else ring):
            if any(-81 < x < -60 and 37 < y < 51 for x, y in part):
                rings.append([[round(x, 3), round(y, 3)] for x, y in part])
    result[name] = dict(local=name in regions, rings=rings)
Path("web/borders.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")
