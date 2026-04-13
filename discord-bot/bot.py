"""Discord bot for AI Assistant — monitors #capture channel and posts briefings.

Watches for messages in the #capture channel and appends them to
data/knowledge/inbox.md for later processing by the AI assistant.

Environment variables:
    DISCORD_TOKEN - Bot token from Discord Developer Portal
    DATA_PATH     - Path to data directory (default: /app/data)
"""

import os
from datetime import datetime
from pathlib import Path

import discord

TOKEN = os.environ["DISCORD_TOKEN"]
DATA_PATH = Path(os.environ.get("DATA_PATH", "/app/data"))
INBOX_FILE = DATA_PATH / "knowledge" / "inbox.md"
CAPTURE_CHANNEL = "capture"


class CaptureBot(discord.Client):
    async def on_ready(self):
        print(f"Bot connected as {self.user} — watching #{CAPTURE_CHANNEL}")

    async def on_message(self, message):
        # Ignore bot's own messages
        if message.author == self.user:
            return

        # Only capture from #capture channel
        if message.channel.name != CAPTURE_CHANNEL:
            return

        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M")
        content = message.content.strip()

        # Handle attachments
        attachments = ""
        if message.attachments:
            urls = ", ".join(a.url for a in message.attachments)
            attachments = f" [attachments: {urls}]"

        entry = f"- [{timestamp}] [discord] {content}{attachments}\n"

        # Ensure inbox file exists
        INBOX_FILE.parent.mkdir(parents=True, exist_ok=True)
        if not INBOX_FILE.exists():
            INBOX_FILE.write_text("# Knowledge Inbox\n\n## Unprocessed\n\n")

        # Append to inbox
        with open(INBOX_FILE, "a", encoding="utf-8") as f:
            f.write(entry)

        # React to confirm capture
        await message.add_reaction("\u2705")
        print(f"Captured from {message.author}: {content[:50]}...")


intents = discord.Intents.default()
intents.message_content = True

client = CaptureBot(intents=intents)
client.run(TOKEN)
