# Data used by the address and phone fields

| File | Source | Licence |
|---|---|---|
| `regions/*.ts` (states, provinces, emirates, prefectures) | [country-region-data](https://github.com/country-regions/country-region-data) 4.1.0, `data.json` | MIT, Copyright (c) Ben Keen and contributors |
| `dial-codes.ts` (dial codes, possible national lengths, trunk prefixes) | [libphonenumber-js](https://gitlab.com/catamphetamine/libphonenumber-js) 1.13.19, `metadata.min.json`, derived from [Google libphonenumber](https://github.com/google/libphonenumber) | MIT (libphonenumber-js); Apache-2.0 (libphonenumber metadata) |

India, US and Canada lists, postal rules and labels are our own (`index.ts`); India's names are the GST place-of-supply names.

To refresh: take the two packages with `npm pack`, and rewrite the same format (one `;`-separated string per country,
`CODE|Name` where the short code is what gets stored, as for Australia; otherwise the name).
