"""SolidBench as a fedshop-discovery benchmark: every pod a publisher with its own Virtuoso endpoint.

The jbr experiment runs the two steps as its dataGenerationCommand and workloadGenerationCommand:

  python3 solidbench.py data <SolidBench generated/> <$GENERATED> [--endpoints 1.0]
  python3 solidbench.py workload <SolidBench generated/> <$GENERATED>

data: SolidBench's documents (out-fragments) as fedshop-discovery's publish step writes them: per publisher a graph
file with the triples of its documents, publishers.json, and placements.nq for the triples that sit in another
document than their subject's (tags with odd IRIs). fedshop-discovery's fragment step then writes the same
documents again. Publishers are the pods and the shared data (www.ldbc.eu: forums, tags; dbpedia.org: places).
workload: SolidBench's query instances (out-queries) as workload/qNN/instance_i/, with reference answers computed
by Virtuoso over the graph files.
"""
import argparse
import csv
import json
import random
import re
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "http://solidbench-server:3000/"   # SolidBench's base URL, kept as base_url: the proxy takes its host name
PODS = BASE + "pods/"                     # dropped from IRIs: fedshop-discovery wants every storage at <base><name>/
FIRST_PORT = 34300                        # fedshop-discovery's virtuoso.first_service_port
VIRTUOSO = "openlink/virtuoso-opensource-7@sha256:2c7453b3e401bca274f46972117a18cf1965c6b30afb9b8c86cb4340c0c9ba70"
TEMPLATES = [f"interactive-discover-{i}" for i in range(1, 9)] + [f"interactive-short-{i}" for i in range(1, 8)]
TERM = re.compile(r'<[^>]*>|_:\S+|"(?:[^"\\]|\\.)*"(?:\^\^<[^>]*>|@[\w-]+)?')
DATETIME = '"^^<http://www.w3.org/2001/XMLSchema#dateTime>'


def rewrite(iri):
    return iri.replace(PODS, BASE)


def term(text, document):
    """A term as documents and Virtuoso both write it: a blank node as an IRI in its document, so that it joins across
    requests to an endpoint, and dateTimes without .000, which Virtuoso drops."""
    if text.startswith("_:"):
        return f"<{document}#{text[2:]}>"
    if text.startswith("<"):
        return rewrite(text)
    if text.endswith(".000Z" + DATETIME):
        return text[:-len(".000Z" + DATETIME)] + "Z" + DATETIME
    return text


def data(solidbench, generated, endpoints, seed):
    root = Path(solidbench, "out-fragments", "http", "solidbench-server_3000")
    benchmark = Path(generated, "benchmark")
    (benchmark / "data" / "discoverable").mkdir(parents=True, exist_ok=True)
    pods = sorted(root.glob("pods/*"))
    shared = sorted(d for d in root.iterdir() if d.name != "pods")
    served = set(random.Random(seed).sample([d.name for d in pods], round(endpoints * len(pods))))
    publishers, port, documents = {}, FIRST_PORT, 0
    with open(benchmark / "placements.nq", "w") as placements:
        for directory in pods + shared:
            name, storage, triples = directory.name, f"{BASE}{directory.name}/", set()
            for path in sorted(directory.rglob("*.nq")):
                documents += 1
                document, placed = rewrite(BASE + path.relative_to(root).as_posix()[:-len(".nq")]), set()
                for line in open(path, encoding="utf-8"):
                    terms = [term(t, document) for t in TERM.findall(line)[:3]]
                    # Left out, with the .meta and filters/ files: the links to SolidBench's derived resources
                    if len(terms) < 3 or terms[2].endswith("/.meta>"):
                        continue
                    triple = " ".join(terms)
                    triples.add(triple)
                    # The fragment step puts a triple in its subject's document, if the subject is in its storage
                    if not (terms[0].startswith("<" + storage) and terms[0][1:-1].split("#")[0] == document):
                        placed.add(triple)
                placements.writelines(f"{t} <{document}> .\n" for t in sorted(placed))
            Path(benchmark, "data", "discoverable", f"{name}.nt").write_text("".join(f"{t} .\n" for t in sorted(triples)))
            info = {"kind": "pod" if directory in pods else "shared", "known": False, "service": name in served,
                    "layout": "solidbench", "storage": storage, "file": f"discoverable/{name}.nt",
                    "triples": len(triples)}
            if info["service"]:
                info.update(port=port, endpoint=f"http://{urllib.parse.urlparse(BASE).hostname}:{port}/{name}/sparql")
                port += 1
            publishers[name] = info
    (benchmark / "publishers.json").write_text(json.dumps(publishers, indent=1))
    print(f"{len(publishers)} publishers ({len(served)} with an endpoint), {documents} documents, "
          f"{sum(i['triples'] for i in publishers.values())} triples")


def workload(solidbench, generated, image):
    benchmark = Path(generated, "benchmark")
    names = {}
    for number, template in enumerate(TEMPLATES, 1):
        names[f"q{number:02}"] = template
        text = Path(solidbench, "out-queries", f"{template}.sparql").read_text()
        for i, query in enumerate(q for q in re.split(r"\n\s*\n", text) if q.strip()):
            instance = Path(benchmark, "workload", f"q{number:02}", f"instance_{i}")
            instance.mkdir(parents=True, exist_ok=True)
            for form in ("plain.sparql", "injected.sparql"):     # no SERVICE clauses: both forms are the same
                (instance / form).write_text(rewrite(query.strip()) + "\n")
    (benchmark / "templates.json").write_text(json.dumps(names, indent=1))
    with virtuoso(benchmark, image) as endpoint:
        for instance in sorted(Path(benchmark, "workload").glob("q*/instance_*")):
            # Virtuoso answers an xsd:boolean as the integer 0 or 1, the engine as false or true (short-7)
            query = re.sub(r'"(true|false)"\^\^xsd:boolean', r'"\1"', (instance / "plain.sparql").read_text())
            variables, rows = select(endpoint, query)
            for name in ("plain-results.csv", "results.csv"):
                with open(instance / name, "w", newline="") as f:
                    csv.writer(f).writerows([variables, *rows])
            print(f"{instance.parent.name}/{instance.name} ({names[instance.parent.name]}): {len(rows)} rows")


class virtuoso:
    """A Virtuoso container with every graph loaded as the experiment loads them (its load.sql), removed afterwards."""

    def __init__(self, benchmark, image):
        self.benchmark, self.image, self.name = benchmark, image, f"solidbench-reference-{int(time.time())}"

    def __enter__(self):
        subprocess.run(["docker", "run", "-d", "--name", self.name, "-p", "127.0.0.1::8890",
                        "-e", "DBA_PASSWORD=dba", "-e", "VIRT_SPARQL_ResultSetMaxRows=0",
                        "-e", "VIRT_SPARQL_MaxQueryExecutionTime=0", "-e", "VIRT_SPARQL_MaxQueryCostEstimationTime=0",
                        "-e", "VIRT_Parameters_NumberOfBuffers=340000", "-e", "VIRT_Parameters_MaxDirtyBuffers=250000",
                        "-v", f"{(self.benchmark / 'data').resolve()}:/usr/share/proj:ro",
                        "-v", f"{(self.benchmark / 'virtuoso/main/load.sql').resolve()}:"
                              "/opt/virtuoso-opensource/initdb.d/load.sql:ro",
                        self.image], check=True, stdout=subprocess.DEVNULL)
        port = subprocess.run(["docker", "port", self.name, "8890"], check=True, capture_output=True,
                              text=True).stdout.split(":")[-1].strip()
        endpoint = f"http://127.0.0.1:{port}/sparql"
        expected = {i["storage"]: i["triples"] for i in json.loads((self.benchmark / "publishers.json").read_text()).values()}
        count = "SELECT ?g (COUNT(*) AS ?n) WHERE { GRAPH ?g { ?s ?p ?o } } GROUP BY ?g"
        for _ in range(720):    # Virtuoso runs load.sql before it serves HTTP, which takes minutes at scale 0.1
            time.sleep(5)
            try:
                loaded = dict(select(endpoint, count)[1])
                break
            except OSError:
                continue
        else:
            self.__exit__()
            raise RuntimeError(f"Virtuoso ({self.name}) did not answer within an hour")
        wrong = {g: (int(loaded.get(g, 0)), n) for g, n in expected.items() if int(loaded.get(g, 0)) != n}
        if wrong:
            self.__exit__()
            raise RuntimeError(f"Virtuoso holds other triple counts than publishers.json (loaded, expected): "
                               f"{dict(list(wrong.items())[:5])}")
        return endpoint

    def __exit__(self, *_):
        subprocess.run(["docker", "rm", "-f", self.name], stdout=subprocess.DEVNULL)


def select(endpoint, query):
    """Variables and rows, each value as the engine's answers are scored: the term's value."""
    request = urllib.request.Request(endpoint, urllib.parse.urlencode({"query": query}).encode(),
                                     {"Accept": "application/sparql-results+json"})
    with urllib.request.urlopen(request) as response:
        results = json.load(response)
    variables = results["head"]["vars"]
    return variables, [[b.get(v, {}).get("value", "") for v in variables] for b in results["results"]["bindings"]]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("step", choices=["data", "workload"])
    parser.add_argument("solidbench", help="SolidBench's generated/ directory (out-fragments, out-queries)")
    parser.add_argument("generated", help="the experiment's generated/ directory ($GENERATED)")
    parser.add_argument("--endpoints", type=float, default=1.0, help="share of the pods with an endpoint (data)")
    parser.add_argument("--seed", type=int, default=42, help="which pods have an endpoint (data)")
    parser.add_argument("--virtuoso-image", default=VIRTUOSO, help="computes the reference answers (workload)")
    args = parser.parse_args()
    if args.step == "data":
        data(args.solidbench, args.generated, args.endpoints, args.seed)
    else:
        workload(args.solidbench, args.generated, args.virtuoso_image)
