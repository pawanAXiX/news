# Daily generator: source and provider review

Review date: **2026-12-29**. These are the official documentation and permission
statements consulted for the initial configuration. This is a conservative
permission assessment for a draft-only, factual explainer workflow, not permission
to republish entire feeds or arbitrary linked articles.

## Connectivity verification status

The live dry run attempted all ten configured endpoints (robots.txt first). DNS
resolution failed locally for every origin (`ENOTFOUND`). Web research retrieved
the Hacker News top-stories JSON, but did not retrieve live RSS/Atom, GDELT or HN
item responses. Therefore, the full live integration is **not verified**. No
publisher text was ingested from inaccessible endpoints. Re-run the live dry run
on a networked machine before enabling unattended daily generation.

| Endpoint | Official documentation / endpoint evidence | Live check from this workspace |
| --- | --- | --- |
| `https://trends.google.com/trending/rss?geo=US`, GB, DE, FR, IN | [Google Trends RSS export help](https://support.google.com/trends/answer/3076011), [Google Terms](https://policies.google.com/terms) | All five blocked by DNS; raw feeds not retrieved by web research |
| `https://hacker-news.firebaseio.com/v0/topstories.json` and `/v0/item/<id>.json` | [Official API](https://github.com/HackerNews/API), [YC announcement](https://www.ycombinator.com/blog/hacker-news-api) | Top-stories JSON retrieved through web research; local DNS and live item check blocked |
| `https://www.nist.gov/news-events/news/rss.xml` | [Official NIST feed directory](https://www.nist.gov/pao/nist-rss-feeds) links directly to this URL | DNS blocked; RSS response not verified |
| `https://www.noaa.gov/rss.xml` | [Official NOAA feed information](https://www.noaa.gov/rss-feeds) identifies this URL | DNS blocked; RSS response not verified |
| `https://www.gov.uk/search/news-and-communications.atom` | [GOV.UK news directory](https://www.gov.uk/search/news-and-communications) links to this Atom endpoint | DNS blocked; Atom response not verified |
| `https://api.gdeltproject.org/api/v2/doc/doc` (ArticleList JSON, one English-language 24-hour query) | [DOC 2 API documentation](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | DNS blocked; JSON response not verified |

The site has no runtime integration with these endpoints. The Node script
queries them only during a daily run. An unavailable/forbidden feed cannot cause
the generator to guess at content or bypass access restrictions.

## Allowed uses

- **Google Trends:** the official Trending Now RSS export is intended for
  consuming trend signals. Its terms prohibit automated access in violation of
  machine-readable restrictions. Only titles, timestamps, region signals and
  linked URLs are used for discovery; no Trends text is submitted to AI. The
  generator does not follow links to unreviewed publishers.
- **Hacker News:** use the official documented read-only Firebase API, not HTML
  scraping. Read a bounded number of public story IDs, external URLs, titles
  and timestamps. Do not read or send profiles, comments, usernames or post
  bodies to a model.
- **GDELT:** the [GDELT terms](https://www.gdeltproject.org/about.html) permit use
  of its released research data with citation and link. Its [rate-limit
  guidance](https://blog.gdeltproject.org/ukraine-api-rate-limiting-web-ngrams-3-0/)
  calls for restraint. One DOC API request per run, no retrying that endpoint.
  Information from GDELT is a discovery signal; it is not a licence to ingest
  third-party articles. Accepted drafts influenced by GDELT include attribution.
  Discovery powered in part by the [GDELT Project](https://www.gdeltproject.org/).
- **NIST:** [copyright and disclaimers](https://www.nist.gov/copyrights-disclaimers)
  allow copying/distribution of NIST public information other than material
  marked as copyrighted. Use first-party textual news only; cite NIST.
- **NOAA:** [usage guidance](https://www.noaa.gov/office-education/outreach-communication/faq)
  and [NOAA Library copyright guidance](https://library.noaa.gov/blogs/news-research-highlights/question-of-the-quarter-noaacopyright)
  describe federal/NOAA-origin works, attribution and exclusions for third-party
  material. The script skips suspect third-party content and does not ingest
  images or video. The article remains an independent AI-assisted draft, not
  an official NOAA work. NIST and NOAA share the same Department of Commerce
  ownership group and **never count as two independent publishers**.
- **GOV.UK:** [terms](https://www.gov.uk/help/terms-conditions) allow feed use and
  reuse of qualifying material under the [Open Government Licence v3](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
  Exclude personal data and third-party rights; include the OGL attribution in
  the Markdown when a qualifying source is used.

For any publisher or linked article, an RSS feed alone does not grant a
full-text or AI licence. Add publishers deliberately to `config/feeds.json`:
review the exact feed, article paths, terms, site-specific licence and AI/data
use terms; set the exact allowed HTTPS URL prefixes, permission note,
terms URLs, region, owner group and review date. `mode: "discovery"` means
titles/links only; `mode: "evidence"` is reserved for first-party text whose
reuse and submission to AI providers is permitted. Do not mark publishers as
independent if they share ownership, editorial control, a wire service or
a single underlying announcement. Do not approve copyrighted third-party
excerpts merely because they appear on an open website.

The approval date expires after 90 days by default. Review terms again when
they change; the script cannot reliably interpret new legal terms by itself.
At runtime it checks robots.txt before fetching each origin, including each
redirect destination; a missing robots.txt (404/410) is treated as no published
rules, while access errors or ambiguous responses are denied. It respects the
identified crawler rules, relevant explicit AI-use restrictions, content
signals, crawl delays, response limits and no-AI/no-snippet markers. Do not add
cookies, credentials, user-agent impersonation, blocked-site workarounds,
alternate paywall access or hidden-content extraction.

## AI provider review

| Priority | Provider | Configured model | Official reference |
| --- | --- | --- | --- |
| 1 | Gemini | `gemini-3.8-flash` | [Models](https://ai.google.dev/gemini-api/docs/models), [generateContent API](https://ai.google.dev/api/generate-content), [terms](https://ai.google.dev/gemini-api/terms) |
| 2 | Groq | `openai/gpt-oss-120b` | [Supported models](https://console.groq.com/docs/models), [Chat API](https://console.groq.com/docs/api-reference), [data controls](https://console.groq.com/docs/your-data) |
| 3 | OpenRouter | `openai/gpt-oss-20b:free` | [Free model catalog entry](https://openrouter.ai/openai/gpt-oss-20b:free), [free variants](https://openrouter.ai/docs/guides/routing/model-variants/free), [provider data controls](https://openrouter.ai/docs/guides/routing/provider-selection) |

Exact model IDs were confirmed in the official catalogs on the review date.
Authenticated inference was **not tested** (no API keys and no DNS access).
Availability, rate limits, free capacity, JSON-mode support and provider
terms can change. Edit `config/models.json` when needed; OpenRouter refuses
non-`:free` model IDs, uses no paid add-ons/fallback IDs and requests
`provider.data_collection: "deny"`. That setting may leave no available free
endpoint; the script then drops the candidate. Gemini and Groq use the
configured API account and may incur charges. Gemini's unpaid service terms
permit use of submitted data to improve its services; never submit personal,
sensitive, confidential or restricted text. Review your account's provider
data-retention terms before use and use an appropriate paid account if needed.
Only publicly reusable approved evidence is sent to a model.

Provider HTTP status, schema error paths and call counts are logged; API keys,
raw responses and prompts are not logged. Every attempted HTTP inference,
including failed calls/retries and both generation and verification, counts
towards the hard limit of 20. Retry once for transient errors, honor short
Retry-After intervals, otherwise fall back; after repeated transport/rate
failure a provider is unavailable for the rest of the run. An explicit safety
refusal is not routed around.
