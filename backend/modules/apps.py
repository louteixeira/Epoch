from django.apps import AppConfig, apps


class ModulesConfig(AppConfig):
    # This file has two configs; this one is the modules app's own
    default = True
    default_auto_field = "django.db.models.BigAutoField"
    name = "modules"


class ModuleConfig(AppConfig):
    """An optional module. id names it in the API and the database; on_by_default is whether
    a new install has it on. Subclass it as `base.ModuleConfig` after `from modules import
    apps as base`, so Django finds one config in the module's apps.py."""

    default_auto_field = "django.db.models.BigAutoField"
    id = ""
    description = ""
    on_by_default = True


def all_modules():
    return [config for config in apps.get_app_configs() if isinstance(config, ModuleConfig)]
