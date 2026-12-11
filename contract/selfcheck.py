import sys
import types

genlayer = types.ModuleType("genlayer")


class _VM:
    class UserError(Exception):
        def __init__(self, message):
            self.message = message

    class Return:
        def __init__(self, calldata):
            self.calldata = calldata


class _Public:
    @staticmethod
    def write(fn):
        return fn

    @staticmethod
    def view(fn):
        return fn


class _Nondet:
    web = None
    exec_prompt = None


class _GL:
    vm = _VM
    public = _Public()
    nondet = _Nondet

    class Contract:
        pass


genlayer.gl = _GL
genlayer.Contract = _GL.Contract
genlayer.TreeMap = dict
genlayer.DynArray = list
genlayer.u256 = int
genlayer.Address = str
sys.modules["genlayer"] = genlayer

import tripwire

# 1. UNREADABLE never reaches latest/history/count, even when verified is true.
assert tripwire._stores_verified({"verified": True, "verdict": "SAFE"}) is True
assert tripwire._stores_verified({"verified": True, "verdict": "UNREADABLE"}) is False
assert tripwire._stores_verified({"verified": False, "verdict": "SAFE"}) is False
assert tripwire._stores_verified({"verified": False, "verdict": "UNREADABLE"}) is False

# 2. Dependency files go after project files, so truncation drops them first.
files = {
    "node_modules/@openzeppelin/contracts/token/ERC20/ERC20.sol": {"content": "DEP_NODE"},
    "lib/forge-std/src/Test.sol": {"content": "DEP_LIB"},
    "@scope/pkg/X.sol": {"content": "DEP_AT"},
    "src/Token.sol": {"content": "PROJECT"},
}
joined = tripwire._join_sources({"sources": files})
project_at = joined.index("PROJECT")
assert project_at < joined.index("DEP_AT") < joined.index("DEP_LIB") < joined.index("DEP_NODE")

small_project = {
    "src/Token.sol": {"content": "P" * 600},
    "lib/Big.sol": {"content": "D" * 13000},
}
text, truncated = tripwire._cut(tripwire._join_sources({"sources": small_project}))
assert truncated is True and len(text) == 12000
assert "P" * 600 in text
assert "D" * 13000 not in text

big_project = {
    "src/Token.sol": {"content": "P" * 13000},
    "lib/X.sol": {"content": "DEP"},
}
text, truncated = tripwire._cut(tripwire._join_sources({"sources": big_project}))
assert truncated is True and "// FILE: lib/X.sol" not in text

# 3. Equivalence also compares proxy and match.
base = {"verdict": "SAFE", "verified": True, "truncated": False, "proxy": False, "match": "exact_match", "score": 10}
assert tripwire._equivalent(base, dict(base, score=25)) is True
assert tripwire._equivalent(base, dict(base, score=26)) is False
assert tripwire._equivalent(base, dict(base, proxy=True)) is False
assert tripwire._equivalent(base, dict(base, match="match")) is False

print("selfcheck OK")
