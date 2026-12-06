from typing import Any
from urllib.parse import urlencode

from rest_framework import serializers

from apps.catalog.images import product_thumbnail
from apps.catalog.models import Product

from .models import Order, OrderItem, OrderStatusEvent


class OrderTransitionSerializer(serializers.Serializer[dict[str, Any]]):
    expected_version = serializers.IntegerField(min_value=1, required=False)


class CheckoutAddressSerializer(serializers.Serializer[dict[str, Any]]):
    receiver = serializers.CharField(max_length=100)
    phone = serializers.CharField(max_length=20)
    street = serializers.CharField(max_length=255)
    email = serializers.EmailField(required=False)
    note = serializers.CharField(max_length=400, required=False, allow_blank=True)
    area = serializers.DictField(
        child=serializers.CharField(max_length=100), required=False
    )


class OrderItemSerializer(serializers.ModelSerializer[OrderItem]):
    thumbnail = serializers.SerializerMethodField()
    product_slug = serializers.SerializerMethodField()
    reviewed = serializers.SerializerMethodField()

    def get_thumbnail(self, obj: OrderItem) -> str | None:
        return product_thumbnail(obj.variant.product, obj.color_snapshot)

    def get_product_slug(self, obj: OrderItem) -> str | None:
        product = obj.variant.product
        return product.slug if product.status == Product.Status.PUBLISHED else None

    def get_reviewed(self, obj: OrderItem) -> bool:
        return hasattr(obj, "review")

    class Meta:
        model = OrderItem
        fields = [
            "id",
            "variant_id",
            "product_name_snapshot",
            "thumbnail",
            "product_slug",
            "reviewed",
            "sku_snapshot",
            "size_snapshot",
            "color_snapshot",
            "unit_price",
            "qty",
            "line_subtotal",
        ]


class OrderStatusEventSerializer(serializers.ModelSerializer[OrderStatusEvent]):
    class Meta:
        model = OrderStatusEvent
        fields = ["from_status", "to_status", "created_at"]


class OrderSerializer(serializers.ModelSerializer[Order]):
    sepay = serializers.SerializerMethodField()
    items = OrderItemSerializer(many=True, read_only=True)
    status_history = OrderStatusEventSerializer(many=True, read_only=True)

    def get_sepay(self, obj: Order) -> dict[str, str] | None:
        if obj.payment_method not in Order.SEPAY_METHODS:
            return None
        details = {"code": obj.sepay.code, "account_number": obj.sepay.account_number}
        if obj.payment_method == Order.PaymentMethod.SEPAY_LIVE:
            query = urlencode(
                {
                    "acc": obj.sepay.account_number,
                    "bank": "970422",
                    "amount": int(obj.total),
                    "des": obj.sepay.code,
                    "template": "compact",
                }
            )
            details.update(
                bank_name="MBBank",
                account_holder=obj.sepay.account_holder,
                qr_url=f"https://vietqr.app/img?{query}",
            )
        return details

    class Meta:
        model = Order
        fields = [
            "id",
            "number",
            "status",
            "payment_method",
            "payment_status",
            "sepay",
            "currency",
            "subtotal",
            "discount",
            "shipping",
            "total",
            "address_snapshot",
            "version",
            "created_at",
            "items",
            "status_history",
        ]
