import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from apps.shopping_assistant.ai_runtime import (
    circuit_open,
    cooldown,
    record,
    reserve,
    usage,
)


def test_real_redis_limits_concurrent_customers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # This suite is opt-in via a dedicated Redis service, never an application Redis DB.
    url = os.environ["AI_TEST_REDIS_URL"]
    monkeypatch.setattr("apps.shopping_assistant.ai_runtime.time", lambda: 180000)
    monkeypatch.setenv("REDIS_URL", url)
    monkeypatch.setenv("AI_REDIS_PREFIX", f"qhs:integration:{uuid4().hex}")
    monkeypatch.setenv("AI_RATE_LIMIT_PER_MINUTE", "8")
    monkeypatch.setenv("AI_RATE_LIMIT_PER_DAY", "50")
    with ThreadPoolExecutor(max_workers=12) as pool:
        results = list(pool.map(lambda i: reserve(f"user:{i}"), range(24)))
    assert results.count(None) == 8
    assert results.count("minute") == 16
    monkeypatch.setenv("AI_RATE_LIMIT_PER_MINUTE", "80")
    monkeypatch.setenv("AI_RATE_LIMIT_PER_DAY", "8")
    assert reserve("user:new") == "day"

    cooldown("gemini", 90)
    assert circuit_open("gemini")
    assert not circuit_open("openai")
    record(gemini_requests=1, gemini_input=30)
    data = usage()
    assert data["shared"] is True
    providers = data["providers"]
    assert isinstance(providers, dict)
    assert providers["gemini"]["input"] == 30


def test_real_redis_isolates_actor_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("REDIS_URL", os.environ["AI_TEST_REDIS_URL"])
    monkeypatch.setenv("AI_REDIS_PREFIX", f"qhs:integration:{uuid4().hex}")
    monkeypatch.setenv("AI_RATE_LIMIT_PER_MINUTE", "50")
    monkeypatch.setenv("AI_RATE_LIMIT_PER_DAY", "50")
    monkeypatch.setenv("AI_GUEST_RATE_LIMIT_PER_MINUTE", "1")
    monkeypatch.setenv("AI_USER_RATE_LIMIT_PER_MINUTE", "2")
    for identity, capacity in (("guest:192.0.2.1", 1), ("user:test-user", 2)):
        assert [reserve(identity) for _ in range(capacity)] == [None] * capacity
        assert reserve(identity) == "actor"
    assert reserve("guest:192.0.2.2") is None
    assert reserve("user:another") is None
