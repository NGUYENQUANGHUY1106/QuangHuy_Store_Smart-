from typing import Any

from django.core.management.base import BaseCommand

from apps.shopping_assistant.models import Conversation, conversation_cutoff


class Command(BaseCommand):
    help = "Delete expired shopping conversations and their messages."

    def handle(self, *args: Any, **options: Any) -> None:
        deleted, _ = Conversation.objects.filter(
            updated_at__lt=conversation_cutoff()
        ).delete()
        self.stdout.write(f"Deleted {deleted} expired assistant records.")
