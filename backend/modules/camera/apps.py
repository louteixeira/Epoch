from modules import apps as base


class CameraConfig(base.ModuleConfig):
    name = "modules.camera"
    label = "camera"
    id = "camera"
    verbose_name = "Live camera"
    description = "Watch each printer's camera on the Overview, in the tray and in Settings."
