# Third-party notices

Epoch is MIT-licensed (see [LICENSE](LICENSE)). The Docker image and the
desktop installer also ship third-party software under its own licence. Most
of it is MIT, BSD, ISC or Apache-2.0; the packages below have licences that ask
for a notice.

| Package | Licence | Used for |
|---|---|---|
| [python-zeroconf](https://github.com/python-zeroconf/python-zeroconf) | LGPL-2.1-or-later | finds printers on the network |
| [py-gcode-metadata](https://github.com/prusa3d/gcode-metadata) | LGPL-2.0-or-later | reads slicer metadata from G-code |
| [certifi](https://github.com/certifi/python-certifi) | MPL-2.0 | root certificates for HTTPS requests |
| [Inter](https://github.com/rsms/inter) (`@fontsource-variable/inter`) | SIL OFL 1.1 | the app's font |

The LGPL packages are used unmodified, as separate Python packages: in the
Docker image they sit in the Python environment, and in the desktop installer
they are separate files in the `epoch-server` folder. You can replace them with
your own build of the same package. Their full licence texts and source are at
the links above.

The complete list of dependencies and their versions is in
[`backend/uv.lock`](backend/uv.lock) and
[`frontend/package-lock.json`](frontend/package-lock.json).
