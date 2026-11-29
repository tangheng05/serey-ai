# Connect a domain at Cloudflare

- DNS page: Cloudflare dashboard, choose the domain, then DNS, then Records.
- Add a CNAME: Add record, type CNAME, name `www` (or `@`), target is the value from Serey, and set the proxy to DNS only (grey cloud).
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: Cloudflare flattens CNAMEs at the root, so add a CNAME with name `@` pointing to the Serey target.
