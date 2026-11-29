# Connect a domain at GoDaddy

- DNS page: GoDaddy, My Products, next to the domain choose DNS, then DNS Records.
- Add a CNAME: Add New Record, type CNAME, name `www`, value is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: GoDaddy cannot put a CNAME on the root domain. Forward the root to `www` in GoDaddy (Domain Forwarding), or move DNS to Cloudflare for free.
