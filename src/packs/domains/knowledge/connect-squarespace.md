# Connect a domain at Squarespace

- DNS page: Squarespace Domains, choose the domain, then DNS Settings (Google Domains moved here).
- Add a CNAME: Under Custom Records add a record, type CNAME, host `www`, data is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: Squarespace has no root CNAME. Use domain forwarding from the root to `www`, or move DNS to Cloudflare for free.
