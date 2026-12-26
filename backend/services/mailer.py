"""Sends sign-up and password-reset codes by email over SMTP (Gmail by default)."""
from __future__ import annotations

import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, make_msgid

SMTP_HOST = os.getenv("SMTP_HOST", "").strip() or "smtp.gmail.com"
SMTP_PORT = int(os.getenv("SMTP_PORT", "").strip() or "465")
SMTP_USER = os.getenv("SMTP_USER", "").strip()
# Google shows app passwords in groups of four; the spaces are not part of the password.
SMTP_PASSWORD = os.getenv("SMTP_PASSWORD", "").replace(" ", "").strip()
SMTP_FROM = os.getenv("SMTP_FROM", "").strip() or SMTP_USER
BRAND = "Covelle Digital Wardrobe"

COPY = {
    "register": (
        "Confirm your email",
        "Enter this code on Covelle to finish creating your account:",
        "If you didn't try to create an account, you can ignore this email.",
    ),
    "reset": (
        "Reset your password",
        "Enter this code on Covelle to choose a new password:",
        "If you didn't ask for this, ignore this email. Your password stays the same.",
    ),
}


def mail_enabled() -> bool:
    return bool(SMTP_USER and SMTP_PASSWORD)


def send_code(to: str, code: str, purpose: str, minutes: int) -> None:
    title, intro, outro = COPY[purpose]
    msg = EmailMessage()
    msg["Subject"] = f"{code} is your Covelle code"
    msg["From"] = formataddr((BRAND, SMTP_FROM))
    msg["To"] = to
    msg["Message-ID"] = make_msgid(domain=SMTP_FROM.rpartition("@")[2] or None)
    msg.set_content(f"{title}\n\n{intro}\n\n{code}\n\nThe code works for {minutes} minutes.\n{outro}\n")
    msg.add_alternative(
        f"""<div style="font-family:Georgia,serif;max-width:440px;margin:0 auto;padding:32px 20px;color:#2b2523">
<h2 style="font-weight:400;margin:0 0 16px">{title}</h2>
<p style="font:15px/1.6 Arial,sans-serif">{intro}</p>
<p style="font:600 32px/1 Arial,sans-serif;letter-spacing:8px;margin:28px 0">{code}</p>
<p style="font:13px/1.6 Arial,sans-serif;color:#6f6662">The code works for {minutes} minutes.<br>{outro}</p>
</div>""",
        subtype="html",
    )
    context = ssl.create_default_context()
    if SMTP_PORT == 465:
        server = smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=12, context=context)
    else:
        server = smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=12)
    with server:
        if SMTP_PORT != 465:
            server.starttls(context=context)
        server.login(SMTP_USER, SMTP_PASSWORD)
        server.send_message(msg)
