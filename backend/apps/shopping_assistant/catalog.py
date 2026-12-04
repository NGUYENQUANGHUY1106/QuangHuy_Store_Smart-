import re
import unicodedata
from difflib import SequenceMatcher
from typing import Any
from uuid import UUID

from django.db.models import Exists, Min, OuterRef, Prefetch, Q

from apps.catalog.images import prefetch_thumbnails, product_thumbnail
from apps.catalog.models import Product, ProductVariant
from apps.catalog.serializers import VariantSerializer


def normalize(value: str) -> str:
    value = unicodedata.normalize("NFKD", value.lower().replace("đ", "d"))
    return " ".join(
        re.sub(
            r"[^a-z0-9 ]",
            " ",
            "".join(c for c in value if not unicodedata.combining(c)),
        ).split()
    )


def search_cards(
    query: str, size: str, color: str, max_price: int | None, slug: str = ""
) -> list[dict[str, Any]]:
    candidates = Product.objects.filter(status=Product.Status.PUBLISHED)
    if not slug and (max_price or not query):
        matching = ProductVariant.objects.filter(
            product_id=OuterRef("pk"), is_active=True
        )
        if size:
            matching = matching.filter(size__iexact=size)
        if max_price:
            matching = matching.filter(unit_price__lte=max_price)
        if not query:
            matching = matching.filter(inventory__stock_qty__gt=0)
        filtered_candidates = candidates.filter(Exists(matching))
    else:
        filtered_candidates = candidates
    if slug:
        ids = list(candidates.filter(slug=slug).values_list("pk", flat=True))
    elif query:
        tokens = normalize(query).split()
        ranked: list[tuple[float, UUID]] = []
        for pk, name, brand, category in filtered_candidates.values_list(
            "pk", "name", "brand__name", "category__name"
        ).iterator():
            title = normalize(f"{name} {brand} {category}").split()
            scores = [
                max(
                    (
                        1
                        if word == token
                        else SequenceMatcher(None, token, word).ratio()
                        if len(token) >= 4
                        else 0
                        for word in title
                    ),
                    default=0,
                )
                for token in tokens
            ]
            if scores and min(scores) >= 0.74:
                ranked.append((sum(scores) / len(scores), pk))
        ids = [
            pk for _, pk in sorted(ranked, key=lambda item: (-item[0], item[1]))[:60]
        ]
    else:
        ids = list(
            filtered_candidates.order_by("name").values_list("pk", flat=True)[:60]
        )
    rows = (
        candidates.filter(pk__in=ids)
        .select_related("brand")
        .prefetch_related(
            prefetch_thumbnails(),
            Prefetch(
                "variants",
                queryset=ProductVariant.objects.filter(is_active=True).select_related(
                    "inventory"
                ),
            ),
        )
        .annotate(
            lowest=Min("variants__unit_price", filter=Q(variants__is_active=True))
        )
    )
    by_id = {str(row.pk): row for row in rows}
    color_phrase = f" {normalize(color)} "
    cards = []
    for pk in ids:
        product = by_id.get(str(pk))
        if product is None:
            continue
        variants = [
            dict(
                VariantSerializer(variant).data,
                thumbnail=product_thumbnail(product, variant.color),
            )
            for variant in product.variants.all()
            if (not size or normalize(variant.size) == normalize(size))
            and (not color or color_phrase in f" {normalize(variant.color)} ")
            and (not max_price or variant.unit_price <= max_price)
        ]
        available = [variant for variant in variants if variant["stock_qty"] > 0]
        if not slug and not available and (not query or max_price is not None):
            continue
        cards.append(
            {
                "id": str(product.pk),
                "slug": product.slug,
                "name": product.name,
                "brand": product.brand.name,
                "description": product.description[:500],
                "thumbnail": product_thumbnail(product),
                "from_price": str(product.lowest)
                if product.lowest is not None
                else None,
                "variants": available[:24],
            }
        )
    if not slug and (size or color):
        cards.sort(key=lambda card: not card["variants"])
    return cards[:6]
