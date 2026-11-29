# Connect a domain at your registrar

- DNS page: look for DNS, DNS records, Advanced DNS or Manage DNS in your registrar account.
- Add a CNAME: Add a record, type CNAME, name `www`, target is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: If the root domain will not take a CNAME, look for ALIAS, ANAME or CNAME flattening; otherwise redirect the root to `www`, or move DNS to Cloudflare for free.
