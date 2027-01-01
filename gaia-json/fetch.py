"""Independently verify the archived Gaia DR3 sample, ignoring response order."""
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ENDPOINT = "https://gea.esac.esa.int/tap-server/tap/sync"
QUERY = "SELECT TOP 1000 source_id FROM gaiadr3.gaia_source WHERE random_index<1000"


def read_ids(data):
    header, *values = data.decode("ascii").splitlines()
    if header != "source_id" or len(values) != 1000 or not all(v.isdigit() for v in values):
        raise ValueError("Unexpected Gaia response")
    ids = sorted(map(int, values))
    if len(set(ids)) != 1000 or not 0 < ids[0] <= ids[-1] < 2**63:
        raise ValueError("Invalid or duplicate key")
    return ids


if __name__ == "__main__":
    params = urlencode(dict(REQUEST="doQuery", LANG="ADQL", FORMAT="csv", QUERY=QUERY))
    with urlopen(ENDPOINT + "?" + params, timeout=60) as response:
        live = read_ids(response.read())
    if live != read_ids(Path(__file__).with_name("source_id.csv").read_bytes()):
        raise SystemExit("Source set differs from the snapshot")
    print("All 1,000 source IDs match.")
