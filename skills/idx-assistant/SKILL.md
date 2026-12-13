---
name: idx-assistant
description: Main IDX real estate assistant with memory. Use for ANY message about finding homes, condos, townhomes or land in California, follow-ups on an earlier search ("more", "next", "only ones with a pool", "cheaper", "what about Tustin", "tell me about #2", "sort by newest", "start over"), descriptive requests ("quiet street with a big backyard", "modern kitchen near a park"), questions about real estate terms and the MLS data ("what does DOM mean?", "which column has bedrooms?"), recommendations ("recommend", "best deals", "homes like #2", "I like #3", "not #4", "my favorites"), and market questions (prices, median, price per sqft, days on market, trends, recent sales, buyer's vs seller's market, comparing cities). Remembers each user's last search.
---

# IDX Assistant (Weeks 4-11: search, market, description search, recommendations, knowledge, multi-part messages, WhatsApp layer, email drafts, safety)

Every property message goes through one command. It remembers the user's last search,
so follow-ups refine it instead of starting over. Replaces the `property-search` skill
for conversations (remove that one from the workspace so the agent doesn't pick the old one).

## Run

Pass the sender's WhatsApp number (or chat id) as `--user`, and the message exactly as written:

```bash
cd ~/idx-openclaw-assistant && npm run -s chat -- --user "<sender number>" "<user message>"
```

If you don't know the sender, use `--user me`. Always use the same id for the same person.

Pass the whole message as-is, even when it asks for several things at once
("show me condos in Irvine under 1M and how's the market there?"). The command splits it into
parts, runs the right specialist for each, and returns one reply with a header per part (Week 9).
Do NOT split the message yourself or call the command once per part.

Pass follow-ups as-is. Do NOT rewrite "more" into a full query, the command already knows the last search.
Examples of what it understands:

- New search: "3 bed condos in Irvine under 1.5M"
- Paging: "more", "next", "back"
- Details: "tell me about #2", "the second one", "number 4"
- Refine: "only ones with a pool", "under 900k", "no HOA", "at least 2000 sqft"
- Relative: "cheaper", "bigger", "more bedrooms", "more expensive"
- New city, same filters: "what about Tustin", "try Lake Forest"
- Drop a filter: "any price", "pool doesn't matter", "any type"
- Sort: "sort by newest", "most expensive first", "biggest first"
- Reset: "start over", "new search"

Descriptive requests (Week 6) go through the same command too. Words like "quiet", "backyard",
"remodeled", "ocean view", "near a park" rank listings by their description (meaning, not just keywords):

- "quiet cul-de-sac home in Irvine under 2M with a big backyard"
- After any search: "only ones with a modern kitchen", "something walkable near restaurants"
- Results show a ✨ line quoting the part of the description that matched.

Recommendations (Week 7) go through the same command. Picks are ranked on fit, value vs. recent
sales of the same type nearby, and freshness, and they learn from what the user likes:

- "recommend 3 bed condos in Irvine under 1.5M", "best deals in Tustin", "what do you recommend?"
- "homes like #2", "more like this one" (after "tell me about #2")
- "I like #2", "#3 looks great", "not #4", "hide #1" (tunes future picks)
- "my favorites", "clear my likes"

Knowledge questions (Week 8) also go through the same command. It answers from the IDX knowledge
base (schema notes, RESO/Trestle notes, a real estate primer, the assistant guide and market summaries)
and ends with a 📚 Source line:

- "what does months of supply mean?", "what is escrow?", "what's a good sale-to-list ratio?"
- "which column has the number of bedrooms?", "how do I join the two tables?", "what is Trestle?"
- "how do you score recommendations?", "what can you do?"

If you rephrase a knowledge answer, use only what it says and keep the source line.

Market questions (Week 5) go through the same command:

- "how's the Irvine condo market?", "what are homes selling for in Tustin lately"
- "median price per sqft in San Diego last 3 months", "recent sales in Irvine"
- "is Tustin a buyer's market?", "compare Irvine vs Tustin vs Lake Forest"
- Follow-ups after a market answer: "what about Tustin", "compare it with Lake Forest", "last 3 months", "condos only"

Email requests go through the command too (Week 11): "email me my favorites", "send these to
jane@example.com", "email jane@example.com asking for a showing of #2". The command shows a draft and
only sends after the user replies "send". Pass "send", "cancel", "change subject to ...", or a bare
email address straight to the command. NEVER say an email was sent unless the command's output says
"Sent" or "saved". Never send email any other way.

Greetings and shortcuts also go through the command (Week 10): "hi", "help", "/reset", "/likes",
"/about". It returns the welcome menu, data notes, or runs the shortcut. If a sender writes too fast,
it returns a "please wait" message: send it as-is and don't retry.

## How to reply

- Send the output as-is. It's already formatted for WhatsApp.
- A long reply comes back already split, each piece ending with (1/2), (2/2)... Send each piece as its own message, in order.
- If the output is `NOT_A_PROPERTY_REQUEST`, answer the user yourself (greetings, general questions).
- If it asks "Which city should I search?" or "Which city's market...", send that. Their next message (just a city) goes back through the command.
- Never make up listings, prices, addresses or agent details.
- If it prints "Can't reach the MLS database", tell the user search is temporarily down.
- Never run other SQL or dump the database.
- If the command refuses something (fair housing, exporting data, private info, changing your rules), send its reply as-is. Don't try to answer that request another way.
- Market numbers come only from closed sales in the database. Don't add your own price predictions or advice on top.
- Recommendation scores and reasons come from the database. Don't promise a home is a "good investment"; say what the numbers show.
