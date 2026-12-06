import hashlib
import hmac
import re
import secrets
import time
from typing import Any

from django.conf import settings
from django.db import transaction
from rest_framework import serializers
from rest_framework.parsers import JSONParser
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Order, SePayLiveReceipt, SePayPayment, SePayReceipt


def sepay_enabled() -> bool:
    return bool(
        settings.PAYMENT_SANDBOX_ENABLED
        and settings.SEPAY_TEST_WEBHOOK_SECRET
        and re.fullmatch(r"[0-9]{1,32}", settings.SEPAY_TEST_ACCOUNT_NUMBER)
    )


def sepay_live_checkout_enabled() -> bool:
    return bool(
        settings.SEPAY_LIVE_CHECKOUT_ENABLED
        and settings.SEPAY_LIVE_WEBHOOK_SECRET
        and re.fullmatch(r"[0-9]{1,32}", settings.SEPAY_LIVE_ACCOUNT_NUMBER)
        and 0 < len(settings.SEPAY_LIVE_ACCOUNT_HOLDER) <= 100
    )


def create_sepay_payment(order: Order) -> None:
    live = order.payment_method == Order.PaymentMethod.SEPAY_LIVE
    account_number = (
        settings.SEPAY_LIVE_ACCOUNT_NUMBER
        if live
        else settings.SEPAY_TEST_ACCOUNT_NUMBER
    )
    for _ in range(10):
        code = f"QHS{secrets.randbelow(100_000_000):08d}"
        _, created = SePayPayment.objects.get_or_create(
            code=code,
            defaults={
                "order": order,
                "account_number": account_number,
                "account_holder": settings.SEPAY_LIVE_ACCOUNT_HOLDER if live else "",
            },
        )
        if created:
            return
    raise RuntimeError("Unable to allocate a unique SePay payment code.")


class SePayNotification(serializers.Serializer[dict[str, Any]]):
    id = serializers.IntegerField(min_value=0, max_value=(1 << 63) - 1)
    code = serializers.CharField(
        max_length=100, allow_null=True, allow_blank=True, required=False
    )
    content = serializers.CharField(
        max_length=4000, allow_blank=True, allow_null=True, required=False
    )
    accountNumber = serializers.RegexField(r"\A[0-9]{1,32}\Z")
    transferType = serializers.ChoiceField(("in", "out"))
    transferAmount = serializers.DecimalField(
        max_digits=14, decimal_places=2, min_value=1
    )


class SePayWebhookView(APIView):
    authentication_classes = []
    parser_classes = [JSONParser]
    permission_classes = []
    throttle_classes = []
    live = False

    def post(self, request: Request) -> Response:
        if not self.live and not sepay_enabled():
            return Response({"success": False}, status=404)
        secret = (
            settings.SEPAY_LIVE_WEBHOOK_SECRET
            if self.live
            else settings.SEPAY_TEST_WEBHOOK_SECRET
        )
        if not secret:
            return Response({"success": False}, status=404)
        timestamp = request.headers.get("X-SePay-Timestamp", "")
        if (
            not re.fullmatch(r"[0-9]{1,12}", timestamp)
            or abs(time.time() - int(timestamp)) > 300
        ):
            return Response({"success": False}, status=401)
        if len(request.body) > 16_384:
            return Response({"success": False}, status=413)
        expected = (
            "sha256="
            + hmac.new(
                secret.encode(),
                timestamp.encode() + b"." + request.body,
                hashlib.sha256,
            ).hexdigest()
        )
        signature = request.headers.get("X-SePay-Signature", "")
        if not re.fullmatch(
            r"sha256=[0-9a-f]{64}", signature
        ) or not hmac.compare_digest(expected, signature):
            return Response({"success": False}, status=401)

        payload = SePayNotification(data=request.data)
        payload.is_valid(raise_exception=True)
        event = payload.validated_data
        if event["id"] == 0:
            # SePay's dashboard sends a sample with ID 0 to test connectivity.
            return Response({"success": True})
        code = event.get("code") or ""
        if self.live and not code:
            # A signed Live event may contain the order code only in the bank memo.
            matches = re.findall(
                r"(?<![A-Z0-9])QHS[0-9]{8}(?![A-Z0-9])",
                (event.get("content") or "").upper(),
            )
            if len(matches) == 1:
                code = matches[0]
        if event["transferType"] == "in" and re.fullmatch(r"QHS[0-9]{8}", code):
            method = (
                Order.PaymentMethod.SEPAY_LIVE
                if self.live
                else Order.PaymentMethod.SEPAY_SANDBOX
            )
            with transaction.atomic():
                payment = SePayPayment.objects.filter(
                    code=code,
                    account_number=event["accountNumber"],
                    order__payment_method=method,
                ).first()
                if payment:
                    order = Order.objects.select_for_update().get(pk=payment.order_id)
                    amount = event["transferAmount"]
                    if order.currency != "VND" or amount != order.total:
                        outcome = "amount_mismatch"
                    elif order.status == Order.Status.CANCELLED:
                        outcome = "cancelled_order"
                    elif order.payment_status == Order.PaymentStatus.PAID:
                        outcome = "already_paid"
                    else:
                        outcome = "paid"
                    receipts = SePayLiveReceipt if self.live else SePayReceipt
                    _, created = receipts.objects.get_or_create(
                        transaction_id=event["id"],
                        defaults={
                            "payment": payment,
                            "amount": amount,
                            "outcome": outcome,
                        },
                    )
                    if created and outcome == "paid":
                        order.payment_status = Order.PaymentStatus.PAID
                        order.version += 1
                        order.save(
                            update_fields=["payment_status", "version", "updated_at"]
                        )
        return Response({"success": True})
