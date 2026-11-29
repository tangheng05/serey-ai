# Connect a domain at Porkbun

- DNS page: Porkbun, Domain Management, click DNS next to the domain.
- Add a CNAME: Add a record, type CNAME, host `www`, answer is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: Porkbun supports ALIAS: add type ALIAS, host empty (root), answer is the Serey target.
