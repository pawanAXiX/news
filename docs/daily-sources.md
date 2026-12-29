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

## Additional requested discovery feeds (disabled)

| Candidate endpoint | Review finding | Status |
| --- | --- | --- |
| `https://www.bing.com/news/search?q=technology&format=rss` | [Microsoft Services Agreement, Bing and MSN section](https://www.microsoft.com/en-us/servicesagreement) restricts consumer materials to personal, noncommercial use unless separately authorized or otherwise permitted by law. The RSS view is not the documented Bing Search API; [the API was retired on August 11, 2025](https://learn.microsoft.com/en-us/lifecycle/announcements/bing-search-api-retirement/). | Raw feed not retrievable in the research environment. Disabled pending permission and verification. |
| `https://news.yahoo.com/rss/topstories` | [Yahoo US terms](https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html) and [India terms](https://legal.yahoo.com/in/en/yahoo/terms/otos/index.html) describe RSS use as unchanged, attributed display with article links. They do not establish permission for this automated editorial workflow. | Raw feed not retrievable in the research environment. Disabled pending permission and verification. |

Both are configured as discovery-only candidates with empty evidence scopes.
The collector skips them before making any request, including robots.txt.
Do not enable them without confirmation that the intended use is authorized,
review of the applicable terms and a successful endpoint check. Even if
approved for discovery, aggregators do not establish independent reporting
or rights to ingest third-party text. Expanding the eligible, independent
publisher sources is still needed to increase the number of qualifying drafts.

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

## Additional publishers: reuse categories

The following are configured with explicit reuse categories. A reader RSS URL
or a permission to publish facts does not establish permission to automatically
retrieve or send full articles to AI providers. No unchanged republication
workflow is implemented. All B and C entries are disabled and have empty article
scopes; the schema prevents them from being marked as evidence.

| Category | Publisher | Feed / permission review and status |
| --- | --- | --- |
| A | Global Voices | [Official feeds](https://globalvoices.org/feeds/) and [republishing guidelines](https://globalvoices.org/about/global-voices-attribution-policy/): CC BY 3.0 for original Global Voices content unless otherwise stated. Enabled for a guarded runtime check; direct live feed/HTML retrieval was unavailable here. [External feed monitor](https://checkrss.com/rss-feeds/news/) reported availability on 2026-12-28. |
| B | The Conversation | [Feeds](https://theconversation.com/global/feeds), [UK guidelines](https://theconversation.com/uk/republishing-guidelines): unchanged republication with author credit, link and counter; commercial licensing and edition-specific restrictions apply. Direct feed unverified. |
| B | The New Humanitarian | [RSS](https://www.thenewhumanitarian.org/content/rss-feeds), [republishing guidelines](https://www.thenewhumanitarian.org/republish): marked articles only, non-commercial CC BY-NC-ND, supplied HTML, credits, tracking pixel and original canonical URL. Direct HTTPS feed unverified. |
| C | The Kathmandu Post | Supplied RSS returned content in web research; [Kantipur terms](https://new.kathmandupost.com/termsofservice) restrict automated access. |
| C | OnlineKhabar | Supplied feed unverified; [English-site terms](https://english.onlinekhabar.com/terms-to-use) do not establish permission for the Nepali site. |
| C | Setopati | Supplied feed unverified; [terms](https://www.setopati.com/pages/terms-and-conditions) do not establish automated publishing permission. |
| C | Nepali Times | Supplied feed unverified; [terms](https://nepalitimes.com/terms) restrict data mining and scraping. |
| C | The Himalayan Times | [Official RSS directory](https://www.thehimalayantimes.com/rss); environment feed candidate unverified directly and automated publishing permission not confirmed. |
| C | Kantipur | [Kantipur terms](https://new.kathmandupost.com/termsofservice); no verified feed. Same ownership group as The Kathmandu Post. |
| C | Ratopati | [Publisher site](https://www.ratopati.com/); no verified feed or automated-use permission. |
| C | The Rising Nepal | [Publisher information](https://www.risingnepaldaily.com/news-search); state-owned Gorkhapatra Corporation does not automatically imply public-domain text. Feed and permission unverified. |
| C | TechCrunch | [RSS terms](https://techcrunch.com/rss-terms-of-use/) permit unchanged attributed feed display; direct feed and automatic editorial reuse unverified. |
| C | The Verge | [Licensing guidance](https://corp.voxmedia.com/licensing/); candidate RSS and automatic editorial reuse unverified. |
| C | Ars Technica | [Official feeds](https://arstechnica.com/rss-feeds/) and [publisher agreement](https://www.condenast.com/user-agreement); direct feed and automatic editorial reuse unverified. |

Global Voices uses its listed main feed and year-specific 2026/2027 article
prefixes; update them during terms review. Feed excerpts are discarded; the
article must confirm its author and publication date, and any explicitly
declared licence must match the configured licence. Existing robots/AI
restrictions, third-party and paywall exclusions still apply. The credited
author is taken from article metadata/byline, not generated by AI. The site
renders the author, original article link and CC BY 3.0 licence near the title,
marking the text as adapted. Human reviewers must check original authorship,
additional credits and conflicting article-level rights; missing or ambiguous
credits mean do not publish. [Global Voices' AI policy](https://globalvoices.org/about/global-voices-policy-on-ai/)
also applies to its own contributor workflow; respect any article-specific
restriction. Contact Global Voices about recurring republication if appropriate.

B and C entries are candidates for **title/link discovery only**, never full
article evidence. For an actual facts-only workflow, use independently confirmed
facts from authorized sources rather than feeding copyrighted publisher text to
the model. Even if a candidate later becomes enabled for discovery, it cannot
count toward the two independent evidence groups. Review exact terms, confirm
authorization for the intended use and verify the feed before changing enabled.

## Expanded daily coverage

Reviewed 2026-12-29. The source list now includes targeted official feeds and
openly licensed publications. All 26 enabled collection operations
(including Trends, HN, existing publisher feeds and GDELT) were attempted via
the production collector without AI calls. All failed at local DNS resolution
(`ENOTFOUND`); 16 disabled publisher entries were skipped. This is not a
successful live integration test. Official directories and independent feed
monitors document availability, but the live runner must successfully fetch,
parse and check robots before an item is collected and confirm article rights
and dates before it can become evidence.

| Scope | Source and feed | Rights / availability evidence |
| --- | --- | --- |
| Banking and financial policy | Federal Reserve Board: [all press releases](https://www.federalreserve.gov/feeds/feeds.htm) | [Disclaimer](https://www.federalreserve.gov/disclaimer.htm) permits first-party public-domain reuse with credit; [feed monitor](https://feeder.co/discover/f36ca3b154/federalreserve-gov-feeds-default-htm) reports working. |
| Securities and crypto policy | SEC: [press releases](https://www.sec.gov/about/rss-feeds) | Only official federal employee-produced press release text under [federal works guidance](https://www.usa.gov/government-copyright); do not ingest filings or third-party text. [Feed monitor](https://feeder.co/discover/2a96608a85/sec-gov-news-pressreleases) reports working. |
| Inflation and employment | BLS: [CPI and Employment Situation](https://www.bls.gov/feed/) | [Copyright information](https://www.bls.gov/opub/copyright-information.htm) permits first-party public-domain material; both feed URLs are linked in the official directory, direct live checks unavailable. Same Department of Labor owner. |
| GDP, income and trade | BEA: [news](https://www.bea.gov/news) | [Linking and reuse policy](https://www.bea.gov/about/policies-and-information/linking); [feed monitor](https://feeder.co/discover/55e9bd76ac/bea-gov) reports working. Same Department of Commerce owner as NIST/NOAA. |
| European monetary policy | ECB: [news releases](https://www.ecb.europa.eu/home/html/rss.en.html) | [Copyright policy](https://www.ecb.europa.eu/services/using-our-site/disclaimer/html/index.en.html) allows accurate attributed information use; exclude individual-author papers, speeches, interviews and third-party content. [Monitor](https://feeder.co/discover/334f4aaeeb/ecb-europa-eu) checks HTTP variant; configured official HTTPS URL remains directly unverified. |
| Canadian economics, government, technology, environment, health | Statistics Canada: [The Daily, all subjects](https://www.statcan.gc.ca/en/sc/rss) | [Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence) allows adaptation of first-party information with source/product/reference date and non-endorsement. [Monitor](https://feeder.co/discover/fea2cd5542/statcan-gc-ca-dai-quo-index-eng-htm) reports working. Draft credit includes verified title and publication date; reviewer must confirm the product's reference date. |
| Energy and commodity news | EIA: [Today in Energy](https://www.eia.gov/tools/rssfeeds/) | [About and copyright](https://www.eia.gov/todayinEnergy/about.php) allows attributed first-party public-domain text; direct HTTPS feed unverified. |
| Space and Earth science | NASA: [news releases](https://www.nasa.gov/rss-feeds/) | [NASA content policy](https://www.nasa.gov/nasa-brand-center/images-and-media/) plus first-party federal works guidance; only NASA employee-authored press release text, no multimedia or contractor/company material. [Monitor report](https://feeder.co/knowledge-base/rss-content/nasa-rss-feeds/) confirms endpoint; RSS may also include other content, excluded by exact article path. |
| Earth, mineral supply and nature | USGS: [news releases](https://www.usgs.gov/news/news-releases/national-news-releases) | [Copyright and credit](https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits); [all-news feed monitor](https://feeder.co/es/discover/abdee03dd5/usgs-gov-news-all-feed) reports working; only approved first-party article paths. |
| Health and physical activity research | NIH: [news releases](https://www.nih.gov/news-events/news-releases) | [NIH copyright FAQ](https://www.nih.gov/about-nih/frequently-asked-questions) and [monitor](https://feeder.co/discover/b313f2f948/nih-gov); first-party text only, no medical advice. |
| Science, AI, computing and research | NSF: [news RSS](https://www.nsf.gov/rss) | [Web policies](https://www.nsf.gov/policies/digital) allow reuse of first-party public-domain text; official directory links the feed; direct live check unavailable. |
| Web and browser technology | Chrome for Developers: [blog RSS](https://developer.chrome.com/feeds) | [Google Developers site policies](https://developers.google.com/terms/site-policies) permit CC BY 4.0 adaptation when expressly indicated on the page. Required article notice, author, date, original link and licence are enforced; no code or images ingested. Direct live feed check unavailable. |
| Android and phones | Android Developers: [official blog](https://developer.android.com/blog) | [External feed check](https://zetfeed.com/feeds/android-developers-blog) reports working. Official reader feed is collected as titles/links only, never AI evidence; no confirmed blanket licence for blog text. Shares Alphabet owner with Chrome. |
| Health, climate, economy, AI and global data | Our World in Data: [articles and reuse guidelines](https://ourworldindata.org/faqs) | CC BY 4.0 for first-party text, with author credit and link; [external Atom feed check](https://feeder.co/discover/c77c14c250/ourworldindata-org) reports working. Only data-insights article paths permitted; external data rights require human review. |
| Commodity futures and derivatives | CFTC: [RSS status](https://www.cftc.gov/RSS/index.htm) | Official site says feeds were temporarily disabled in October 2026. Configured as a disabled candidate, without an invented feed URL. |

No quote API or scraping of stock exchanges, gold/silver prices, crypto
exchanges, or closed commercial news providers has been added. Search trends
and GDELT supply broad discovery signals including these subjects, while
official sector feeds supply eligible articles subject to two-source checks,
except explicitly marked official publishers (currently NASA) for labeled
single-source drafts. The main focus remains factual, non-advice explainers; financial and
medical advice, accusations and election content are still excluded.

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
