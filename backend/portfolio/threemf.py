"""Where things live inside a Bambu Studio / OrcaSlicer / Creality Print 3MF project."""
import re

ROOT_MODEL = "3D/3dmodel.model"
MODEL_SETTINGS = "Metadata/model_settings.config"
PROJECT_SETTINGS = "Metadata/project_settings.config"

# Only written once the project has been sliced
SLICE_INFO = "Metadata/slice_info.config"
PLATE_GCODE = re.compile(r"Metadata/plate_(\d+)\.gcode")
