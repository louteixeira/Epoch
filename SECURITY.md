# Security

Epoch is made for a home or other private network: it talks to printers on
your LAN and has no hardening for the open internet.

## Running it safely

- **Keep it on a private network.** Don't expose port 8000 (or the desktop
  app's 47613) to the internet. To reach it from outside, use a VPN such as
  Tailscale or WireGuard instead of port forwarding.
- **Create the admin account straight away.** Until an account exists, the
  first person to open Epoch becomes its admin. After that, registration is
  closed and the admin adds everyone else from Settings.
- **Set `ALLOWED_HOSTS`.** The Docker setup accepts any host name by default so
  it works when opened by the machine's IP address. Set `ALLOWED_HOSTS` in
  `.env` to the names and addresses you use, e.g.
  `ALLOWED_HOSTS=epoch.local,192.168.1.10`.
- **Only give accounts to people you trust.** Epoch connects to whatever
  address a printer or camera is given in Settings, and any signed-in user can
  add or change printers and cameras.

## Reporting a vulnerability

Please report it privately through GitHub: **Security → Report a
vulnerability** on this repository. Please don't open a public issue for it.
