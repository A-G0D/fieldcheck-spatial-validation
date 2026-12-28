"""Rebuild the small station benchmark with the Python standard library."""
import csv
import hashlib
import io
import subprocess
import sys
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

day = "2023-07-15"
base = "https://www.ncei.noaa.gov/data/global-summary-of-the-day/access/2023/"
cache = Path(sys.argv[1])
cache.mkdir(exist_ok=True, parents=True)
out = Path(sys.argv[2])
out.mkdir(exist_ok=True, parents=True)
manifest = Path("data/sources.csv")


def fetch(station):
    if expected[station] == "unavailable":
        return (station, "unavailable", "unavailable"), None
    path = cache / (station + ".csv")
    if not path.exists():
        result = subprocess.run(["curl", "-fsSL", "--max-filesize", "300000",
                                       "--max-time", "30", "--retry", "2", base + path.name], capture_output=True)
        if result.returncode == 22 and not expected[station]:
            print(station, result.stderr.decode())
            return (station, "unavailable", "unavailable"), None
        result.check_returncode()
        raw = result.stdout
        path.write_bytes(raw)
    raw = path.read_bytes()
    digest = hashlib.sha256(raw).hexdigest()
    if expected.get(station) and expected[station] != digest:
        raise ValueError(f"Source changed for {station}")
    rows = [r for r in csv.DictReader(io.StringIO(raw.decode())) if r["DATE"] == day]
    if not rows:
        return (station, digest, "absent"), None
    row, = rows
    assert row["STATION"] == station
    if int(row["TEMP_ATTRIBUTES"]) < 18 or row["TEMP"].strip() == "9999.9":
        return (station, digest, "incomplete"), None
    point = [station, row["LONGITUDE"], row["LATITUDE"], row["TEMP"].strip()]
    return (station, digest, "included"), point


if len(sys.argv) == 4:  # Initial discovery using an ISD history snapshot
    with open(sys.argv[3]) as file:
        expected = {r["USAF"] + r["WBAN"]: None for r in csv.DictReader(file)
                    if r["CTRY"] == "US" and r["STATE"] in ("MA", "ME", "NH", "VT", "RI", "CT")
                    and r["BEGIN"] <= day.replace("-", "") <= r["END"]
                    and r["ICAO"].startswith("K") and r["WBAN"] != "99999"}
else:
    with manifest.open() as file:
        expected = {r["station"]: r["sha256"] for r in csv.DictReader(file)}

with ThreadPoolExecutor(3) as pool:
    results = list(pool.map(fetch, sorted(expected)))
for name, header, items in [
    ("sources", ["station", "sha256", "status"], [r[0] for r in results]),
    ("new-england", ["id", "lon", "lat", "value"], [r[1] for r in results if r[1]])]:
    with (out / (name + ".csv")).open("w", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(header)
        writer.writerows(items)
    print(name, len(items))
