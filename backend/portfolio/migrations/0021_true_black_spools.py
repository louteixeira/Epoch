from django.db import migrations

# What the Add Spool dialog's Black preset used to save: a dark slate grey, not black
OLD_BLACK = "#1f2937"
BLACK = "#000000"


def true_black(apps, schema_editor):
    Spool = apps.get_model("portfolio", "Spool")
    # Slicers write black as #000000, so spools need it to be matched to prints
    Spool.objects.filter(color_hex__iexact=OLD_BLACK).update(color_hex=BLACK)


class Migration(migrations.Migration):

    dependencies = [
        ('portfolio', '0020_printer_last_synced_at'),
    ]

    operations = [
        migrations.RunPython(true_black, migrations.RunPython.noop),
    ]
