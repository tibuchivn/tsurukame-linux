#!/usr/bin/env bash
# Regenerate the AnswerChecker golden corpus from the ORIGINAL Swift code.
# Requires the Swift 6.1.2 Linux toolchain (see ORACLE-README.md).
set -euo pipefail
cd "$(dirname "$0")/.."

SWIFT_ROOT="${SWIFT_ROOT:-$HOME/tools/swift-dl/swift-6.1.2-RELEASE-ubuntu24.04/usr}"
export PATH="$SWIFT_ROOT/bin:$PATH"
export LD_LIBRARY_PATH="$SWIFT_ROOT/lib/swift/linux:$SWIFT_ROOT/lib/swift/host${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

swift build
python3 gen_cases.py > fixtures/cases.jsonl 2> fixtures/gen.log
./.build/debug/Oracle < fixtures/cases.jsonl > fixtures/results.jsonl

python3 - <<'PY'
import json
base = "fixtures"
cases = [json.loads(l) for l in open(base + "/cases.jsonl")]
res = {json.loads(l)["id"]: json.loads(l) for l in open(base + "/results.jsonl")}
with open(base + "/answer_checker.golden.jsonl", "w") as f:
    for c in cases:
        r = res[c["id"]]
        f.write(json.dumps({"case": c, "expected": {k: v for k, v in r.items() if k != "id"}},
                           ensure_ascii=False) + "\n")
print(f"golden corpus: {len(cases)} cases -> fixtures/answer_checker.golden.jsonl")
PY
