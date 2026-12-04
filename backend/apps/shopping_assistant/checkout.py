import re
from decimal import Decimal
from typing import Any
from uuid import uuid4

from django.core import signing
from rest_framework.exceptions import APIException

from apps.catalog.models import Product, ProductVariant
from apps.identity.models import Address, User
from apps.orders.serializers import CheckoutAddressSerializer
from apps.orders.views import CheckoutView, checkout_pricing, normalize_voucher_code

from .catalog import normalize
from .models import Conversation

CONFIRM = {
    "xac nhan",
    "xac nhan dat hang",
    "xac nhan don hang",
    "dong y dat hang",
    "chot don",
}
BUY = re.compile(r"\b(dat hang|dat mua|mua|lay cho|lay \d|chot don)\b")
QUANTITY = re.compile(
    r"\b(?:so luong|lay(?: cho toi)?|mua|doi thanh)\s+(\d{1,4})\b"
    r"|\b(\d{1,4})\s*(?:doi|cai|san pham)\b"
)
ADDRESS_FIELD = re.compile(
    r"(?:^|[;\n])\s*(họ tên|tên|người nhận|sđt|số điện thoại|điện thoại|địa chỉ)"
    r"\s*:\s*([^;\n]+)",
    re.I,
)
ADDRESS_STEP = {
    "ho ten": "receiver",
    "ten": "receiver",
    "nguoi nhan": "receiver",
    "sdt": "phone",
    "so dien thoai": "phone",
    "dien thoai": "phone",
    "dia chi": "street",
}


def requested_quantity(plain: str) -> int | None:
    match = QUANTITY.search(plain)
    return int(match.group(1) or match.group(2)) if match else None


def money(value: str) -> str:
    return f"{Decimal(value):,.0f}".replace(",", ".") + " đ"


def advance(
    conversation: Conversation,
    user: User,
    text: str,
    context: dict[str, Any],
) -> tuple[str, dict[str, Any]]:
    plain = normalize(text)
    draft = dict(context.get("checkout", {}))
    stage = draft.get("stage")
    if plain in {"huy", "huy dat hang", "dung dat hang"}:
        context.pop("checkout", None)
        return "Đã hủy bản nháp. Bạn có thể chọn mẫu khác bất cứ lúc nào.", context

    variant = (
        ProductVariant.objects.select_related("product", "inventory")
        .filter(
            pk=context["variant_id"],
            is_active=True,
            product__status=Product.Status.PUBLISHED,
        )
        .first()
        if context.get("variant_id")
        else None
    )
    if not variant:
        context.pop("checkout", None)
        return (
            "Bạn cho tôi đúng tên mẫu, màu và size còn hàng để chọn một biến thể nhé.",
            context,
        )

    def ask(prompt: str, next_stage: str) -> tuple[str, dict[str, Any]]:
        draft["stage"] = next_stage
        context["checkout"] = draft
        return prompt, context

    quantity = requested_quantity(plain)
    address = draft.setdefault("address", {})
    if not stage:
        qty = quantity if quantity is not None else context.get("quantity")
        if qty is None:
            return ask(
                f"Bạn muốn lấy bao nhiêu đôi {variant.product.name}?", "quantity"
            )
        draft["quantity"] = int(qty)
    elif stage == "quantity":
        if quantity is None and re.fullmatch(r"[0-9]{1,4}", text.strip()):
            quantity = int(text.strip())
        if quantity is None:
            return ask("Bạn nhập số lượng bằng số, ví dụ `2`.", "quantity")
        draft["quantity"] = quantity
    elif (
        stage in {"confirm", "requote"}
        and quantity is not None
        and plain.startswith(("so luong ", "doi thanh "))
    ):
        draft["quantity"] = quantity
        stage = "requote"

    stock = getattr(variant, "inventory", None)
    available = stock.stock_qty if stock else 0
    count = draft["quantity"]
    if not available:
        context.pop("checkout", None)
        return "Biến thể này vừa hết hàng. Bạn hỏi màu hoặc size khác nhé.", context
    if not 1 <= count <= available:
        return ask(f"Hiện còn {available}. Bạn muốn lấy bao nhiêu?", "quantity")

    if stage == "confirm" and plain in CONFIRM:
        try:
            response = CheckoutView.create_order(user, draft["payload"], draft["key"])
        except APIException:
            draft.pop("payload", None)
            draft.pop("key", None)
            return ask(
                "Giá hoặc tồn kho vừa thay đổi. Nhắn `báo giá lại` để xem lại.",
                "requote",
            )
        if response.status_code not in (200, 201):
            return ask(
                "Chưa tạo được đơn. Bạn có thể nhắn `báo giá lại` để thử lại.",
                "confirm",
            )
        order = response.data
        context.pop("checkout", None)
        context["last_order"] = order["number"]
        return (
            f"Phiếu xác nhận COD · {order['number']}\n"
            f"{variant.product.name} · {variant.color} · "
            f"Size {variant.size} × {count}\n"
            f"Tiền hàng {money(order['subtotal'])} · Giảm {money(order['discount'])}\n"
            f"Vận chuyển {money(order['shipping'])}\n"
            f"Cần trả khi nhận hàng: {money(order['total'])}.",
            context,
        )
    note_match = re.match(r"^ghi\s+chú\s*:\s*(.{1,400})$", text, re.I)
    voucher_match = re.match(r"^voucher\s*:\s*([A-Za-z0-9_-]{1,60})$", text, re.I)
    if (
        stage == "confirm"
        and plain not in {"bao gia lai", "doi dia chi"}
        and not (note_match or voucher_match)
    ):
        return ask(
            "Nhắn `Xác nhận đặt hàng` để tạo đơn, `đổi địa chỉ` để sửa, "
            "hoặc `hủy đặt hàng` để dừng.",
            "confirm",
        )

    if not stage or (stage == "quantity" and not address.get("street")):
        if address.get("phone"):
            return ask("Bạn gửi địa chỉ đầy đủ để tôi báo giá nhé.", "street")
        if address.get("receiver"):
            return ask("Số điện thoại người nhận là gì?", "phone")
        if Address.objects.filter(user=user).exists():
            return ask(
                "Dùng địa chỉ đã lưu? Nhắn `dùng địa chỉ mặc định` hoặc `địa chỉ mới`.",
                "saved",
            )
        return ask("Tên người nhận là gì?", "receiver")
    if stage == "saved":
        if plain in {"dia chi moi", "doi dia chi", "khong"}:
            draft["address"] = {}
            return ask("Tên người nhận là gì?", "receiver")
        if plain not in {
            "dung dia chi mac dinh",
            "dia chi mac dinh",
            "dung dia chi da luu",
        }:
            return ask("Nhắn `dùng địa chỉ mặc định` hoặc `địa chỉ mới` nhé.", "saved")
        saved = Address.objects.filter(user=user).first()
        if saved is None:
            return ask("Địa chỉ đã lưu không còn. Tên người nhận là gì?", "receiver")
        address.update(
            receiver=saved.receiver,
            phone=saved.phone,
            street=saved.street,
            area=saved.area,
        )
    if stage in {"confirm", "requote"} and plain == "doi dia chi":
        draft["address"] = {}
        return ask("Tên người nhận là gì?", "receiver")
    if stage in {"receiver", "phone", "street"}:
        fields = {
            ADDRESS_STEP[normalize(label)]: value.strip()
            for label, value in ADDRESS_FIELD.findall(text)
        }
        if not fields:
            fields = {stage: text.strip()}
        receiver = fields.get("receiver", "")
        phone_input = re.sub(r"[ .-]", "", fields.get("phone", ""))
        street = fields.get("street", "")
        if 2 <= len(receiver) <= 100 and any(char.isalpha() for char in receiver):
            address["receiver"] = receiver
        if re.fullmatch(r"(?:0|\+84)[0-9]{9}", phone_input):
            address["phone"] = phone_input
        if 8 <= len(street) <= 255 and any(char.isalpha() for char in street):
            address["street"] = street
        if "receiver" not in address:
            return ask("Bạn nhập họ tên người nhận, tối đa 100 ký tự nhé.", "receiver")
        if "phone" not in address:
            return ask("Số điện thoại người nhận là gì? Ví dụ 09xxxxxxxx.", "phone")
        if "street" not in address:
            return ask(
                "Bạn gửi địa chỉ đầy đủ gồm số nhà, đường và tỉnh/thành nhé.", "street"
            )
    if note_match:
        address["note"] = note_match.group(1).strip()
    if voucher_match:
        draft["voucher"] = voucher_match.group(1)

    form = CheckoutAddressSerializer(data=address)
    if not form.is_valid():
        draft["address"] = {}
        return ask("Thông tin giao hàng chưa hợp lệ. Tên người nhận là gì?", "receiver")
    code = normalize_voucher_code({"voucher_code": draft.get("voucher", "")})
    try:
        amounts, _ = checkout_pricing(user, [(count, variant, stock)], code)
    except APIException:
        draft.pop("voucher", None)
        draft.pop("payload", None)
        return ask(
            "Chưa lấy được báo giá. Nhắn `báo giá lại` hoặc nhập `voucher: MÃ_KHÁC`.",
            "requote",
        )
    draft["payload"] = {
        "assistant_conversation": str(conversation.pk),
        "payment_method": "COD",
        "direct_item": {"variant_id": str(variant.pk), "qty": count},
        "address_snapshot": form.validated_data,
        "voucher_code": code,
        "quote_token": signing.dumps(amounts, salt="checkout-direct"),
    }
    draft["key"] = str(uuid4())
    phone = address["phone"]
    return ask(
        f"{variant.product.name} · {variant.color} · Size {variant.size} × {count}\n"
        f"Tiền hàng {money(amounts['subtotal'])} · Giảm {money(amounts['discount'])}\n"
        f"Vận chuyển {money(amounts['shipping'])} · "
        f"Tổng COD {money(amounts['total'])}\n"
        f"Giao cho {address['receiver']} · •••{phone[-4:]}\n"
        "Nếu đúng, nhắn `Xác nhận đặt hàng`. Bạn cũng có thể nhắn "
        "`số lượng 2`, `đổi địa chỉ`, `ghi chú: …` hoặc `voucher: MÃ`.",
        "confirm",
    )
