# Connect a domain at Namecheap

- DNS page: Namecheap, Domain List, Manage, then the Advanced DNS tab.
- Add a CNAME: Add New Record, type CNAME Record, host `www`, value is the Serey target.
- Add a TXT: choose type TXT, type the name exactly as Serey shows it, and paste the value without extra quotes.
- Type only the host part (for example `www` or `_cf-custom-hostname`); the registrar adds your domain itself.
- Changes usually show up in 5 to 30 minutes, sometimes longer.
Apex: Namecheap offers an ALIAS record: add type ALIAS Record, host `@`, value is the Serey target.
