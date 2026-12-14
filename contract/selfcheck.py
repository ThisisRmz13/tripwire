import json
import sys
import types

genlayer = types.ModuleType("genlayer")

_runtime = {
    "nondet_calls": 0,
    "web_get": None,
    "web_render": None,
    "exec_prompt": None,
}


class _VM:
    class UserError(Exception):
        def __init__(self, message):
            self.message = message

    class Return:
        def __init__(self, calldata):
            self.calldata = calldata

    @staticmethod
    def run_nondet_unsafe(leader_fn, validator_fn):
        _runtime["nondet_calls"] += 1
        leader_out = leader_fn()
        if not validator_fn(_VM.Return(leader_out)):
            raise AssertionError("validator disagreed in selfcheck")
        return leader_out


class _Public:
    @staticmethod
    def write(fn):
        return fn

    @staticmethod
    def view(fn):
        return fn


class _Web:
    @staticmethod
    def get(url):
        _runtime["nondet_calls"] += 1
        return _runtime["web_get"](url)

    @staticmethod
    def render(url, mode="text"):
        _runtime["nondet_calls"] += 1
        return _runtime["web_render"](url, mode=mode)


class _Nondet:
    web = _Web

    @staticmethod
    def exec_prompt(prompt, response_format="json"):
        _runtime["nondet_calls"] += 1
        return _runtime["exec_prompt"](prompt, response_format=response_format)


class _Message:
    sender_address = "0x1111111111111111111111111111111111111111"


class _Contract:
    def __new__(cls, *args, **kwargs):
        inst = super().__new__(cls)
        for name, ann in getattr(cls, "__annotations__", {}).items():
            origin = getattr(ann, "__origin__", ann)
            setattr(inst, name, [] if origin is list else {})
        return inst


class _GL:
    vm = _VM
    public = _Public()
    nondet = _Nondet
    message = _Message
    Contract = _Contract


genlayer.gl = _GL
genlayer.Contract = _Contract
genlayer.TreeMap = dict
genlayer.DynArray = list
genlayer.u256 = int
genlayer.Address = str
sys.modules["genlayer"] = genlayer

import tripwire


class _FakeResponse:
    def __init__(self, status, payload):
        self.status = status
        self.body = json.dumps(payload).encode("utf-8") if isinstance(payload, dict) else payload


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

# 4. Each submission gets its own key: checker plus client_nonce, lowercased.
assert tripwire._validate_client_nonce("AbCd1234-ef56") == "abcd1234-ef56"
for bad in ("short", "x" * 65, "has space 1234", "slash/12345678", "colon:12345678", 123):
    try:
        tripwire._validate_client_nonce(bad)
        raise AssertionError("accepted bad client_nonce: " + str(bad))
    except genlayer.gl.vm.UserError:
        pass
key_a = tripwire._check_key("0xABCDEF", "id-one-1234")
key_b = tripwire._check_key("0xABCDEF", "id-two-1234")
key_c = tripwire._check_key("0xFEDCBA", "id-one-1234")
assert key_a == "0xabcdef:id-one-1234"
assert len({key_a, key_b, key_c}) == 3

# 5. End-to-end contract tests: verified then UNREADABLE leaves latest intact and returns UNREADABLE by check_id.
contract = tripwire.Tripwire()
sender_a = "0xAbCd000000000000000000000000000000000001"
sender_b = "0xAbCd000000000000000000000000000000000002"
dai_addr = "0x6B175474E89094C44Da98b954EedeAC495271d0F"
clean_src = "contract CleanToken { " + ("uint256 public x; " * 20) + "}"
rug_src = "contract RugToken { mapping(address => bool) public blacklist; " + ("uint256 public fee = 99; " * 12) + "}"

_GL.message.sender_address = sender_a
_runtime["web_get"] = lambda url: _FakeResponse(
    200,
    {
        "match": "exact_match",
        "proxyResolution": {"isProxy": False},
        "sources": {"Dai.sol": {"content": clean_src}},
    },
)
_runtime["exec_prompt"] = lambda prompt, response_format="json": {
    "blocks_sells": False,
    "takes_balances": False,
    "owner_powers": False,
    "injection": False,
    "reasons": ["No trap patterns visible."],
}

contract.check_token(1, dai_addr, "Nonce-Clean-01")
verified_id = sender_a.lower() + ":nonce-clean-01"
latest_before = contract.get_latest(1, dai_addr)
assert contract.get_count(1, dai_addr) == 1
assert json.loads(contract.get_check(verified_id))["verdict"] == "SAFE"

# Subsequent verified check whose LLM output cannot be parsed returns UNREADABLE by its check_id without overwriting latest.
_runtime["exec_prompt"] = lambda prompt, response_format="json": "malformed"
contract.check_token(1, dai_addr, "Nonce-Unreadable-02")
unreadable_id = sender_a.lower() + ":nonce-unreadable-02"
unreadable_rec = json.loads(contract.get_check(unreadable_id))
assert unreadable_rec["verdict"] == "UNREADABLE"
assert unreadable_rec["score"] == 0
assert unreadable_rec["check_id"] == unreadable_id
assert contract.get_latest(1, dai_addr) == latest_before
assert contract.get_count(1, dai_addr) == 1

# Subsequent 404 check also stores UNREADABLE in checks and keeps latest intact.
_runtime["web_get"] = lambda url: _FakeResponse(404, {"match": None})
contract.check_token(1, dai_addr, "Nonce-NotFound-03")
not_found_id = sender_a.lower() + ":nonce-notfound-03"
not_found_rec = json.loads(contract.get_check(not_found_id))
assert not_found_rec["verdict"] == "UNREADABLE"
assert not_found_rec["verified"] is False
assert contract.get_latest(1, dai_addr) == latest_before
assert contract.get_count(1, dai_addr) == 1
assert contract.get_check("0x0000000000000000000000000000000000000000:missing-id") == ""

# 6. Two checks from one sender on the same token return their own distinct records.
def _mock_llm_by_source(prompt, response_format="json"):
    if "RugToken" in prompt:
        return {
            "blocks_sells": True,
            "takes_balances": False,
            "owner_powers": True,
            "injection": False,
            "reasons": ["Owner blacklist found."],
        }
    return {
        "blocks_sells": False,
        "takes_balances": False,
        "owner_powers": False,
        "injection": False,
        "reasons": ["Clean token."],
    }

_runtime["exec_prompt"] = _mock_llm_by_source
contract.check_token_unverified(1, dai_addr, "", clean_src, "SameSender-Safe-01")
contract.check_token_unverified(1, dai_addr, "", rug_src, "SameSender-Rug-02")

rec_one = json.loads(contract.get_check(sender_a.lower() + ":samesender-safe-01"))
rec_two = json.loads(contract.get_check(sender_a.lower() + ":samesender-rug-02"))
assert rec_one["verdict"] == "SAFE" and rec_one["score"] == 10
assert rec_two["verdict"] == "HONEYPOT" and rec_two["score"] == 90
assert contract.get_latest(1, dai_addr) == latest_before

# 7. Reused client_nonce raises UserError before any nondet call and leaves the old record unchanged.
snapshot = contract.get_check(sender_a.lower() + ":samesender-safe-01")
_runtime["nondet_calls"] = 0
for call in (
    lambda: contract.check_token_unverified(1, dai_addr, "", rug_src, "SAMESENDER-SAFE-01"),
    lambda: contract.check_token(1, dai_addr, "NONCE-CLEAN-01"),
):
    try:
        call()
        raise AssertionError("reused nonce was accepted")
    except genlayer.gl.vm.UserError:
        pass
assert _runtime["nondet_calls"] == 0
assert contract.get_check(sender_a.lower() + ":samesender-safe-01") == snapshot

# Different sender may reuse the same client_nonce string cleanly.
_GL.message.sender_address = sender_b
contract.check_token_unverified(1, dai_addr, "", rug_src, "SameSender-Safe-01")
assert json.loads(contract.get_check(sender_b.lower() + ":samesender-safe-01"))["verdict"] == "HONEYPOT"

print("selfcheck OK")
