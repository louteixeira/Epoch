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


COST_KEYS = ("filament_cost", "electricity_cost", "total_cost")


def compute_cost(printer, spool_grams, seconds):
    """spool_grams: (spool, grams) pairs; a None spool counts as free."""
    filament = round(sum(filament_cost(spool, grams) for spool, grams in spool_grams), 2)
    electricity = round(electricity_cost(printer, seconds), 2)
    return {
        "filament_cost": filament,
        "electricity_cost": electricity,
        # The parts as shown, so the total shown adds up: 0.56 + 0.17 is 0.73
        "total_cost": round(filament + electricity, 2),
    }
