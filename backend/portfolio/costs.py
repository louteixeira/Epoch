"""Print cost formulas, shared by logged print jobs and estimates."""


def filament_cost(spool, grams):
    if not (spool and spool.price and grams and spool.initial_weight_grams):
        return 0.0
    return (grams / spool.initial_weight_grams) * float(spool.price)


def electricity_cost(printer, seconds):
    if not (printer and seconds):
        return 0.0
    hours = seconds / 3600.0
    kw = printer.power_rating_watts / 1000.0
    return hours * kw * float(printer.electricity_cost_per_kwh)


def compute_cost(printer, spool_grams, seconds):
    """spool_grams: (spool, grams) pairs; a None spool counts as free."""
    filament = sum(filament_cost(spool, grams) for spool, grams in spool_grams)
    electricity = electricity_cost(printer, seconds)
    return {
        "filament_cost": round(filament, 2),
        "electricity_cost": round(electricity, 2),
        "total_cost": round(filament + electricity, 2),
    }
