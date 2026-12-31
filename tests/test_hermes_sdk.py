import importlib.util
import sys
from pathlib import Path

import yaml
from hermes_sdk.testing import FakeServices, TestHost

ROOT = Path(__file__).resolve().parents[1] / "hermes-plugin" / "rizzobs"


def test_sdk_plugin_activates_with_declared_tools_and_hooks():
    spec = importlib.util.spec_from_file_location(
        "sdk_migration_test_plugin", ROOT / "__init__.py",
        submodule_search_locations=[str(ROOT)],
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    try:
        spec.loader.exec_module(module)
        assert not hasattr(module, "register")
        manifest = yaml.safe_load((ROOT / "plugin.yaml").read_text())
        with TestHost(module.plugin, services=FakeServices()):
            declared = module.plugin.declarations()
            assert sorted(declared["provides_tools"]) == sorted(manifest.get("provides_tools") or [])
            assert sorted(declared["provides_hooks"]) == sorted(manifest.get("provides_hooks") or [])
    finally:
        sys.modules.pop(spec.name, None)
