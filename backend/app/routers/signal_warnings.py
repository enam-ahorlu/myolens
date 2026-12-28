"""The response shape of a signal warning, shared by the calibration and session routes."""

from __future__ import annotations

from pydantic import BaseModel

from app.domain.signal_quality import SignalWarning


class SignalWarningOut(BaseModel):
    """A fault found in the uploaded signal. ``channel`` is null when it concerns all of it."""

    fault: str
    channel: str | None

    @staticmethod
    def from_domain(warning: SignalWarning) -> SignalWarningOut:
        return SignalWarningOut(fault=warning.fault.value, channel=warning.channel)
