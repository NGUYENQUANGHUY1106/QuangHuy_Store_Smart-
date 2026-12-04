import os
import uuid
from datetime import datetime, timedelta

from django.conf import settings
from django.db import models
from django.utils import timezone


def conversation_cutoff() -> datetime:
    days = max(1, int(os.getenv("SHOP_ASSISTANT_RETENTION_DAYS", "30")))
    return timezone.now() - timedelta(days=days)


class Conversation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE
    )
    context = models.JSONField(default=dict)
    support_requested = models.BooleanField(default=False, db_index=True)
    revision = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)


class Message(models.Model):
    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="messages"
    )
    role = models.CharField(max_length=12)
    text = models.TextField()
    cards = models.JSONField(default=list)
    unresolved = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class AssistantSettings(models.Model):
    enabled = models.BooleanField(default=True)
    greeting = models.CharField(
        max_length=600,
        default=(
            "Xin chào! Tôi là trợ lý mua sắm của cửa hàng. Tôi có thể giúp bạn tìm "
            "sản phẩm, kiểm tra size, màu sắc, tình trạng tồn kho "
            "và đặt hàng nhanh chóng."
        ),
    )
    suggestions = models.JSONField(default=list)
    policies = models.TextField(blank=True)
