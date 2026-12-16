import smtplib
from email.message import EmailMessage
from urllib.parse import urlencode

from app.core.config import settings


class EmailDeliveryError(Exception):
    pass


def send_workspace_invitation(email: str, name: str, role: str, token: str) -> None:
    if not settings.smtp_host or not settings.smtp_from_email:
        raise EmailDeliveryError("SMTP is not configured. Set SMTP_HOST and SMTP_FROM_EMAIL in backend/.env.")
    if settings.smtp_username and not settings.smtp_starttls:
        raise EmailDeliveryError("Enable SMTP_STARTTLS before using SMTP credentials.")

    invite_url = f"{settings.app_base_url.rstrip('/')}/?{urlencode({'invite': token})}"
    message = EmailMessage()
    try:
        message["Subject"] = f"Invitation to join {role.title()} workspace"
        message["From"] = settings.smtp_from_email
        message["To"] = email
        message.set_content(
            f"Hello {name},\n\n"
            f"You have been invited to join a Nextpluse CRM workspace as {role}.\n"
            f"Accept your invitation and set your password using this secure link:\n\n"
            f"{invite_url}\n\n"
            "This invitation expires in "
            f"{settings.invitation_expire_hours} hours and can only be used once.\n"
        )
    except ValueError as error:
        raise EmailDeliveryError("SMTP_FROM_EMAIL must be a valid email address.") from error

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_starttls:
                smtp.starttls()
            if settings.smtp_username:
                smtp.login(settings.smtp_username, settings.smtp_password)
            smtp.send_message(message)
    except (smtplib.SMTPException, OSError) as error:
        raise EmailDeliveryError("Unable to deliver the invitation email. Check the SMTP settings.") from error
