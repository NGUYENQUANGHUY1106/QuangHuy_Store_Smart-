import hashlib
import logging
import os
from collections.abc import Callable
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from threading import Lock
from time import time

from django.conf import settings
from django.core.cache import cache
from redis import Redis
from redis.backoff import NoBackoff
from redis.exceptions import RedisError
from redis.retry import Retry

logger = logging.getLogger(__name__)
local_lock = Lock()
PROVIDERS = ("gemini", "openai", "groq", "ollama")
PROVIDER_METRICS = ("requests", "errors", "quota", "timeout", "input", "output", "ms")
TURN_METRICS = (
    "messages",
    "local",
    "cache_hits",
    "ai",
    "fallback",
    "limited",
    "ms",
    "confirmations",
    "orders",
)

RESERVE = """
for i, key in ipairs(KEYS) do
    if tonumber(redis.call('GET', key) or 0) >= tonumber(ARGV[i]) then
        return i
    end
end
for i, key in ipairs(KEYS) do
    if redis.call('INCR', key) == 1 then
        redis.call('EXPIRE', key, tonumber(ARGV[#KEYS + i]))
    end
end
return 0
"""

EXTEND = """
if redis.call('PTTL', KEYS[1]) < tonumber(ARGV[1]) * 1000 then
    redis.call('SET', KEYS[1], '1', 'EX', ARGV[1])
end
"""


def number(name: str, default: int, maximum: int = 1_000_000) -> int:
    try:
        return max(0, min(int(os.getenv(name, str(default))), maximum))
    except ValueError:
        logger.warning("Invalid assistant numeric setting: %s", name)
        return default


def enabled(name: str, default: bool = False) -> bool:
    return os.getenv(name, "true" if default else "false").lower() in {
        "1",
        "true",
        "yes",
    }


@lru_cache(maxsize=4)
def redis_client(url: str) -> Redis:
    return Redis.from_url(
        url,
        socket_timeout=0.25,
        socket_connect_timeout=0.25,
        decode_responses=True,
        retry=Retry(NoBackoff(), 0),
    )


def shared() -> Redis | None:
    url = os.getenv("REDIS_URL", "").strip()
    return redis_client(url) if url else None


def key(suffix: str) -> str:
    prefix = os.getenv("AI_REDIS_PREFIX", "qhs:assistant")
    return f"{prefix}:{{assistant}}:{suffix}"


def reserve(actor: str) -> str | None:
    now = int(time())
    token = hashlib.sha256(actor.encode()).hexdigest()[:32]
    limits = (
        (
            "minute",
            key(f"minute:{now // 60}"),
            number("AI_RATE_LIMIT_PER_MINUTE", 12),
            60,
        ),
        (
            "day",
            key(f"day:{now // 86400}"),
            number(
                "AI_RATE_LIMIT_PER_DAY",
                number("SHOP_ASSISTANT_AI_REQUESTS_PER_DAY", 60),
            ),
            86400,
        ),
        (
            "actor",
            key(f"actor:{token}:{now // 60}"),
            number(
                "AI_USER_RATE_LIMIT_PER_MINUTE"
                if actor.startswith("user:")
                else "AI_GUEST_RATE_LIMIT_PER_MINUTE",
                6 if actor.startswith("user:") else 4,
            ),
            60,
        ),
    )
    try:
        redis = shared()
        if redis is not None:
            result = redis.eval(
                RESERVE,
                len(limits),
                *(row[1] for row in limits),
                *(str(row[2]) for row in limits),
                *(str(row[3]) for row in limits),
            )
            if not isinstance(result, (int, str)):
                return "redis"
            index = int(result)
            return limits[index - 1][0] if index else None
        if enabled("AI_REQUIRE_REDIS", default=settings.ASSISTANT_AI_REQUIRE_REDIS):
            return "redis"
        with local_lock:
            for label, name, limit, _ in limits:
                if cache.get(name, 0) >= limit:
                    return label
            for _, name, _, ttl in limits:
                cache.add(name, 0, timeout=ttl)
                cache.incr(name)
    except (RedisError, ValueError):
        return "redis"
    return None


def circuit_open(provider: str) -> bool:
    name = key(f"circuit:{provider}")
    try:
        redis = shared()
        return bool(redis.exists(name) if redis else cache.get(name))
    except (RedisError, ValueError):
        return True


def cooldown(provider: str, seconds: int) -> None:
    name = key(f"circuit:{provider}")
    try:
        redis = shared()
        if redis:
            redis.eval(EXTEND, 1, name, str(seconds))
        else:
            cache.add(name, 1, timeout=seconds)
    except (RedisError, ValueError):
        return


def metric_key() -> str:
    return key(f"metrics:{datetime.now(UTC).date().isoformat()}")


def record(**deltas: int) -> None:
    name = metric_key()
    try:
        redis = shared()
        if redis:
            with redis.pipeline() as pipe:
                for field, value in deltas.items():
                    pipe.hincrby(name, field, value)
                pipe.expire(name, 172800)
                pipe.execute()
        else:
            with local_lock:
                for field, value in deltas.items():
                    cache.add(f"{name}:{field}", 0, timeout=172800)
                    cache.incr(f"{name}:{field}", value)
    except (RedisError, ValueError):
        return


def provider_usage(provider: str, read: Callable[[str], int]) -> dict[str, int | str]:
    fields: dict[str, int | str] = {
        field: read(f"{provider}_{field}") for field in PROVIDER_METRICS
    }
    prefix = f"AI_{provider.upper()}"
    try:
        input_price = Decimal(os.getenv(f"{prefix}_INPUT_USD_PER_MTOK", ""))
        output_price = Decimal(os.getenv(f"{prefix}_OUTPUT_USD_PER_MTOK", ""))
        if all(
            price.is_finite() and 0 <= price <= 10000
            for price in (input_price, output_price)
        ):
            cost = (
                input_price * int(fields["input"])
                + output_price * int(fields["output"])
            ) / 1_000_000
            fields["estimated_usd"] = f"{cost:.6f}"
    except InvalidOperation:
        pass
    return fields


def usage() -> dict[str, object]:
    try:
        redis = shared()
        data = redis.hgetall(metric_key()) if redis else None
        if data is not None and not isinstance(data, dict):
            return {"unavailable": True}
        stored = data if isinstance(data, dict) else None

        def read(field: str) -> int:
            return int(
                stored.get(field, 0)
                if stored is not None
                else cache.get(f"{metric_key()}:{field}", 0)
            )

        return {
            "window": "UTC day",
            "shared": redis is not None,
            "turns": {field: read(field) for field in TURN_METRICS},
            "providers": {
                provider: provider_usage(provider, read) for provider in PROVIDERS
            },
        }
    except (RedisError, ValueError):
        return {"unavailable": True}


def public_answer(topic: str, content: str) -> str:
    digest = hashlib.sha256(content.encode()).hexdigest()[:32]
    name = key(f"public:{topic}:{digest}")
    try:
        redis = shared()
        if redis:
            redis.set(name, content, ex=3600, nx=True)
            return str(redis.get(name) or content)
        return str(cache.get_or_set(name, content, timeout=3600))
    except (RedisError, ValueError):
        return content


def knowledge(topic: str, answer: str | None = None) -> str | None:
    name = key(f"knowledge:v1:{topic}")
    try:
        redis = shared()
        if answer is None:
            value = redis.get(name) if redis else cache.get(name)
            return value if isinstance(value, str) else None
        if redis:
            redis.set(name, answer, ex=3600, nx=True)
        else:
            cache.add(name, answer, timeout=3600)
    except (RedisError, ValueError):
        pass
    return None
