from django.db import models


class ModuleSetting(models.Model):
    """A module switched on or off in Settings; a module without a row is at its default."""

    module = models.CharField(max_length=50, unique=True)
    enabled = models.BooleanField()

    def __str__(self):
        return f"{self.module}: {'on' if self.enabled else 'off'}"
