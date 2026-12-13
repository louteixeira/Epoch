from modules import apps as base


class SlicingConfig(base.ModuleConfig):
    name = "modules.slicing"
    label = "slicing"
    id = "slicing"
    verbose_name = "Slicing"
    description = (
        "Exact time, filament and cost for a model before you slice it, worked out by OrcaSlicer "
        "with your printer's settings and your spools. Needs OrcaSlicer installed."
    )
    on_by_default = False
