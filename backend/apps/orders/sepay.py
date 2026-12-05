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

from .models import Order, SePayPayment, SePayReceipt


def sepay_enabled() -> bool:
    return bool(
        settings.PAYMENT_SANDBOX_ENABLED
        and settings.SEPAY_TEST_WEBHOOK_SECRET
        and re.fullmatch(r"[0-9]{1,32}", settings.SEPAY_TEST_ACCOUNT_NUMBER)
    )


def create_sepay_payment(order: Order) -> None:
    for _ in range(10):
        code = f"QHS{secrets.randbelow(100_000_000):08d}"
        _, created = SePayPayment.objects.get_or_create(
            code=code,
            defaults={
                "order": order,
                "account_number": settings.SEPAY_TEST_ACCOUNT_NUMBER,
            },
        )
        if created:
            return
    raise RuntimeError("Unable to allocate a unique SePay payment code.")


class SePayNotification(serializers.Serializer[dict[str, Any]]):
    id = serializers.IntegerField(min_value=1, max_value=(1 << 63) - 1)
    code = serializers.CharField(max_length=100, allow_null=True, allow_blank=True)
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

    def post(self, request: Request) -> Response:
        if not sepay_enabled():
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
                settings.SEPAY_TEST_WEBHOOK_SECRET.encode(),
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
        if event["transferType"] == "in" and re.fullmatch(
            r"QHS[0-9]{8}", event["code"] or ""
        ):
            with transaction.atomic():
                payment = SePayPayment.objects.filter(code=event["code"]).first()
                if payment and payment.account_number == event["accountNumber"]:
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
                    _, created = SePayReceipt.objects.get_or_create(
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
