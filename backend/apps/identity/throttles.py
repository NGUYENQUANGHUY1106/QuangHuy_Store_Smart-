import time
from ipaddress import IPv6Address, ip_address, ip_network

from django.conf import settings
from django.core.cache import cache
from django.utils.crypto import salted_hmac
from redis.exceptions import RedisError
from rest_framework.exceptions import APIException
from rest_framework.request import Request
from rest_framework.throttling import BaseThrottle
from rest_framework.views import APIView


class AuthLimiterUnavailable(APIException):
    status_code = 503
    default_detail = "Không thể xác thực lúc này. Vui lòng thử lại."
    default_code = "auth_unavailable"


class AuthThrottle(BaseThrottle):
    scope = "login"
    limit = 20
    window = 60
    account_limit: int | None = 8

    def allow_request(self, request: Request, view: APIView) -> bool:
        now = int(time.time())
        bucket, elapsed = divmod(now, self.window)
        self.retry_after = self.window - elapsed
        remote = request.META.get("REMOTE_ADDR", "")
        hops = settings.AUTH_TRUSTED_PROXY_HOPS
        if settings.AUTH_TRUST_CLOUDFLARE_CLIENT_IP:
            remote = request.META.get("HTTP_CF_CONNECTING_IP") or remote
        elif hops:
            chain = request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")
            if len(chain) >= hops:
                remote = chain[-hops].strip()
        try:
            address = ip_address(remote)
            if isinstance(address, IPv6Address):
                address = (
                    address.ipv4_mapped
                    or ip_network((address, 64), strict=False).network_address
                )
            remote = str(address)
        except ValueError:
            remote = "unknown"

        limits = [(f"ip:{remote}", self.limit)]
        if self.account_limit is not None:
            email = (
                request.data.get("email") if isinstance(request.data, dict) else None
            )
            if isinstance(email, str) and 0 < len(email) <= 254:
                limits.append((f"email:{email.strip().casefold()}", self.account_limit))
        try:
            for identifier, limit in limits:
                digest = salted_hmac("auth-throttle", identifier, algorithm="sha256")
                key = f"auth:{self.scope}:{bucket}:{digest.hexdigest()}"
                if not cache.add(key, 1, timeout=self.retry_after + 1):
                    if cache.incr(key) > limit:
                        return False
        except (RedisError, ValueError, OSError) as error:
            raise AuthLimiterUnavailable() from error
        return True

    def wait(self) -> float:
        return float(self.retry_after)


class RegisterThrottle(AuthThrottle):
    scope = "register"
    limit = 5
    account_limit = None


class RefreshThrottle(AuthThrottle):
    scope = "refresh"
    limit = 90
    account_limit = None
