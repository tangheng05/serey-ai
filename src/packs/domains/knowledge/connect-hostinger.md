# Connect a domain at Hostinger

- DNS page: hPanel, Domains, choose the domain, then DNS / Nameservers, then DNS records.
- Add a CNAME: Add a record, type CNAME, name `www`, target is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: Hostinger has no root CNAME. Use a redirect from the root to `www`, or move DNS to Cloudflare for free.
