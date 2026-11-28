# resume-check.py — does a training run that is stopped and started again make the same adapter as one that is not?
#   python -I bench/mm/py/resume-check.py <model dir> <train.jsonl> <work dir>
# It trains a tiny run (the first 24 examples, 2 epochs, a checkpoint after every step) three ways:
#   straight       start to finish, never stopped
#   mid-epoch      stopped just after step 2 (inside the first epoch), then started again
#   epoch end      stopped just after step 3 (the end of the first epoch), then started again
# and passes only if all three adapters are byte for byte the same and every step's loss is the same. It writes
# <work dir>/resume-check.json with what it found. It loads the model: run it on a quiet machine, never beside a
# sealed run. Exit 0 = the same; 1 = they differ; 2 = a run failed.
import hashlib, json, os, subprocess, sys

model_dir, train_path, work = sys.argv[1:4]
here = os.path.dirname(os.path.abspath(__file__))
if os.path.isdir(work) and os.listdir(work):
    print(f"{work} is not empty: give a new, empty work folder (this script deletes nothing)"); sys.exit(2)
os.makedirs(work, exist_ok=True)
lines = [l for l in open(train_path, encoding="utf-8").read().split("\n") if l.strip()][:24]
tiny = os.path.join(work, "tiny.jsonl")
open(tiny, "w", encoding="utf-8", newline="\n").write("\n".join(lines) + "\n")
S = json.load(open(os.path.join(here, "..", "settings.json"), encoding="utf-8"))
S["train"]["epochs"], S["train"]["checkpointEvery"] = 2, 1
settings = os.path.join(work, "settings.json")
json.dump(S, open(settings, "w", encoding="utf-8", newline="\n"), indent=1)


def train(out, stop=None):
    env = dict(os.environ)
    if stop:
        env["STOP_AT_STEP"] = str(stop)
    else:
        env.pop("STOP_AT_STEP", None)
    r = subprocess.run([sys.executable, "-u", os.path.join(here, "train.py"), model_dir, tiny, out, settings], env=env, capture_output=True, text=True, cwd=here)
    return r.returncode, (r.stdout + r.stderr)[-600:]


def result(out):
    log = json.load(open(os.path.join(out, "train-log.json"), encoding="utf-8"))
    sha = hashlib.sha256(open(os.path.join(out, "adapter_model.safetensors"), "rb").read()).hexdigest()
    return {"adapterSha256": sha, "losses": [s["loss"] for s in log["steps"]], "resumed": log.get("resumed", []), "checkpointLeft": os.path.exists(os.path.join(out, "checkpoint.pt"))}


found, ok = {}, True
for name, stop in (("straight", None), ("mid-epoch", 2), ("epoch end", 3)):
    out = os.path.join(work, name.replace(" ", "-"))
    if stop:
        code, tail = train(out, stop)
        if code == 0 or not os.path.exists(os.path.join(out, "checkpoint.pt")):
            print(f"{name}: the run did not stop at step {stop} with a checkpoint\n{tail}"); sys.exit(2)
    code, tail = train(out)
    if code != 0:
        print(f"{name}: the run failed\n{tail}"); sys.exit(2)
    found[name] = result(out)
    print(f"{name}: adapter {found[name]['adapterSha256'][:16]} · losses {found[name]['losses']} · resumed {len(found[name]['resumed'])} time(s)")

base = found["straight"]
for name in ("mid-epoch", "epoch end"):
    same = found[name]["adapterSha256"] == base["adapterSha256"] and found[name]["losses"] == base["losses"]
    ok = ok and same and len(found[name]["resumed"]) == 1 and not found[name]["checkpointLeft"]
    print(f"{name}: {'THE SAME' if same else 'DIFFERENT'} as the straight run")
ok = ok and not base["checkpointLeft"] and base["resumed"] == []
json.dump({"v": "docdec-mm-resume-check/1", "same": ok, "runs": found}, open(os.path.join(work, "resume-check.json"), "w", encoding="utf-8", newline="\n"), indent=1)
print("PASS: a stopped run carries on to the same adapter" if ok else "FAIL: a stopped run does not carry on to the same adapter")
sys.exit(0 if ok else 1)
