from django.db import migrations

from portfolio.gcode_meta import title_from_filename


def legacy_title(filename):
    """How imported prints were titled until now."""
    return filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").title()


def clean_titles(apps, schema_editor):
    PrintJob = apps.get_model("portfolio", "PrintJob")
    for job in PrintJob.objects.all():
        # Titles someone typed themselves are left alone
        if job.title == legacy_title(job.filename):
            job.title = title_from_filename(job.filename)
            job.save(update_fields=["title"])


class Migration(migrations.Migration):

    dependencies = [
        ('portfolio', '0016_printjob_thumbnail'),
    ]

    operations = [
        migrations.RunPython(clean_titles, migrations.RunPython.noop),
    ]
