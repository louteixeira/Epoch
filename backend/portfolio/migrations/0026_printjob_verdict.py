from django.db import migrations, models


def forget_default_verdicts(apps, schema_editor):
    """Synced jobs got rating 5 by default and a note saying they were imported:
    neither came from the user, so they are left for the user to fill in."""
    PrintJob = apps.get_model("portfolio", "PrintJob")
    synced = PrintJob.objects.exclude(moonraker_job_id=None)
    synced.update(rating=None)
    synced.filter(notes__startswith="Auto-imported from printer print history.").update(notes=None)


class Migration(migrations.Migration):

    dependencies = [
        ('portfolio', '0025_spool_initial_weight_min'),
    ]

    operations = [
        migrations.AlterField(
            model_name='printjob',
            name='rating',
            field=models.IntegerField(blank=True, choices=[(1, '1'), (2, '2'), (3, '3'), (4, '4'), (5, '5')], help_text='How the print came out, 1 (failed) to 5; empty until the user says', null=True),
        ),
        migrations.RunPython(forget_default_verdicts, migrations.RunPython.noop),
    ]
