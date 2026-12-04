import re
from typing import Any

from apps.catalog.models import Product, ProductVariant

from .catalog import normalize
from .checkout import requested_quantity

FIELDS = ("product_id", "slug", "name", "color", "size", "variant_id", "quantity")
SELECTION = re.compile(r"^(?:(?:doi|chuyen|chon|lay) (?:sang )?)?(?:mau|size)\b")
CART = re.compile(
    r"^(?:(?:ban )?them|bo|cho) (?:doi nay |mau nay |no )?(?:vao )?gio(?: hang)?"
    r"(?: giup toi| cho toi| nhe)?$"
)
CART_REQUEST = re.compile(
    r"^(?:ban |lam on |vui long )?(?:them|bo|cho)\b.*\b(?:vao gio|gio hang)\b"
)
PURCHASE = re.compile(
    r"^(?:(?:toi )?muon mua|mua ngay|len don|"
    r"dat (?:hang|luon|di|cho toi doi nay)|chot (?:doi nay|doi|mau do|mau|don)|"
    r"lay (?:doi|mau) nay)(?: giup toi| cho toi| nhe| di)?$"
)
SIZE = re.compile(r"\bsize\s+(\d{2}|xs|s|m|l|xl|xxl|freesize)\b")
COLOR = re.compile(
    r"\bmau\s+((?:den|trang|xanh|do|hong|cam|vang|tim|bac|xam|nau|be|kem)\b.*?)"
    r"(?=\s+(?:size|giao|thanh toan|cod|nhe|nha|cho toi)\b|$)"
)
NUMBER = {"mot": 1, "hai": 2, "ba": 3, "bon": 4, "nam": 5}
WORD_QUANTITY = re.compile(r"\b(mot|hai|ba|bon|nam)\s+(?:doi|cai|san pham)\b")


def spoken_quantity(text: str) -> int | None:
    quantity = requested_quantity(text)
    if quantity is not None:
        return quantity
    word = WORD_QUANTITY.search(text)
    return NUMBER[word[1]] if word else None


def apply_selection(
    context: dict[str, Any],
    *,
    slug: str = "",
    color: str = "",
    size: str = "",
    quantity: int | None = None,
    variant_id: str = "",
) -> ProductVariant | None:
    product = Product.objects.filter(
        slug=slug or context.get("slug"),
        status=Product.Status.PUBLISHED,
    ).first()
    if not product:
        return None
    variants = product.variants.filter(is_active=True).select_related("inventory")
    if variant_id:
        selected = variants.filter(pk=variant_id).first()
        if selected is None:
            return None
        color, size = selected.color, selected.size
    if product.slug != context.get("slug"):
        for key in FIELDS:
            context.pop(key, None)
    context.update(product_id=str(product.pk), name=product.name, slug=product.slug)
    if color:
        labels = {
            label
            for label in variants.values_list("color", flat=True)
            if normalize(label) == normalize(color)
        }
        context["color"] = labels.pop() if len(labels) == 1 else color
    if size:
        context["size"] = size
    if quantity is not None:
        context["quantity"] = quantity
    context.pop("variant_id", None)
    target = normalize(context.get("color", ""))
    matching = [
        variant
        for variant in variants
        if not context.get("size")
        or normalize(variant.size) == normalize(context["size"])
    ]
    if target:
        exact = [row for row in matching if normalize(row.color) == target]
        matching = exact or [
            row for row in matching if f" {target} " in f" {normalize(row.color)} "
        ]
    if not target and len(matching) > 1:
        available = [
            row
            for row in matching
            if (stock := getattr(row, "inventory", None)) and stock.stock_qty
        ]
        if len(available) == 1:
            matching = available
    if len(matching) != 1:
        return None
    variant = matching[0]
    context.update(variant_id=str(variant.pk), color=variant.color, size=variant.size)
    return variant


def selection_text(context: dict[str, Any], variant: ProductVariant | None) -> str:
    if variant is None:
        if not context.get("slug"):
            return "Bạn muốn chọn mẫu nào?"
        if context.get("size") and context.get("color"):
            return "Chưa xác định được biến thể đúng màu và size này. Bạn chọn lại nhé."
        if context.get("size"):
            return "Bạn muốn chọn màu nào?"
        if context.get("color"):
            return "Bạn muốn chọn size nào?"
        return "Bạn muốn chọn màu và size nào?"
    stock = getattr(variant, "inventory", None)
    label = f"{variant.product.name} · {variant.color} / {variant.size}"
    if not stock or stock.stock_qty == 0:
        return f"{label} hiện đã hết hàng."
    return f"Đã chọn {label}. Hiện còn {stock.stock_qty} sản phẩm."
