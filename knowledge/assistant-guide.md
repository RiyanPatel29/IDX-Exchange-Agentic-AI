# How to use the IDX assistant

## What the assistant can do

The IDX assistant on WhatsApp can search active California listings, remember your search, show market stats from recent sales, find homes by description, recommend the best value homes, answer questions about real estate terms and the data, and draft emails that you approve before sending.

## Searching for homes

Type what you want in plain English, for example "3 bed condos in Irvine under 1.5M with a pool". Follow-ups refine the same search: "more", "only ones with a pool", "cheaper", "what about Tustin", "sort by newest", "tell me about #2". Say "start over" to clear it.

## Market questions

Ask "how's the Irvine condo market?", "compare Irvine vs Tustin", or "is Tustin a buyer's market?". Reports show median price, price per square foot, days on market, sale-to-list ratio, inventory and months of supply from recent closed sales.

## Recommendations and favorites

Ask "best deals in Irvine under 1.5M" or "recommend 2 bed townhouses in Tustin". Each pick has a score out of 100 with reasons. Say "I like #2" or "not #3" to tune your picks, "homes like #2" for similar homes, and "my favorites" to see the homes you liked.

## How recommendations are scored

Each recommended home gets a score out of 100:

- Fit, 40 points: how well it matches your budget, bedrooms, size, pool, view and HOA wishes. Near misses (up to 10% over budget or one bedroom short) still show, with a warning.
- Value, 35 points: its price per square foot compared with the median price per square foot of recent sales of the same type in its ZIP code (or the city when the ZIP has too few sales). 10% below the median earns full points.
- Freshness, 10 points: newer listings score higher.
- Taste, 15 points: closer to homes you liked, further from homes you passed on.

The top 5 picks include at most 3 from the same ZIP code so you see some variety.

## Description search

Describe the feel you want: "quiet cul-de-sac with a big backyard" or "modern condo with ocean views". This needs the description index built with npm run embed:index.

## Email drafts

Say "email me my favorites" or "draft an email to jane@example.com asking for a showing of #2". The assistant shows the draft and only sends it after you reply "send". Reply "cancel" to discard it.

## Where the data comes from and its limits

Listings come from a snapshot of an IDX feed (rets_property) and sales come from california_sold. The snapshot is not live: a home may already be sold. Sales data starts in March 2026, so there is no year-over-year comparison yet. Always confirm details with the listing agent.

## Privacy

Search sessions are saved under a hashed ID, never the phone number. Sessions are forgotten after 2 hours of inactivity, but your liked homes are kept. Say "start over" to clear a search, or "clear my likes" to clear favorites.
