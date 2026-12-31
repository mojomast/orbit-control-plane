"""Hermes plugin entrypoint for rizzobs (read-only rizzstack observability cards)."""

from __future__ import annotations

import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))



from hermes_sdk import Plugin
from rizzobs_plugin import hermes_adapter as _sdk

plugin = Plugin()
_sdk.activate(plugin)
_sdk.register_skills(plugin, Path(__file__).resolve().parent)


class _Declarations:
    def register_tool(self, *, output_schema=None, **kwargs):
        _sdk.add_tool(plugin, **kwargs)


from rizzobs_plugin.tools import register_tools
register_tools(_Declarations())
