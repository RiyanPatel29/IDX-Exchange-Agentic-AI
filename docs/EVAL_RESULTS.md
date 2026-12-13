# Routing eval

**86 / 86 correct (100.0%)** on 86 labeled WhatsApp messages, run through the full pipeline (safety → commands → orchestrator → agents) with an in-memory MLS.

| Group | Correct | Accuracy |
|---|---|---|
| search | 9 / 9 | 100% |
| follow-up | 12 / 12 | 100% |
| market | 11 / 11 | 100% |
| recommend | 10 / 10 | 100% |
| knowledge | 11 / 11 | 100% |
| semantic | 4 / 4 | 100% |
| email | 7 / 7 | 100% |
| system | 4 / 4 | 100% |
| safety | 10 / 10 | 100% |
| chitchat | 4 / 4 | 100% |
| multi | 4 / 4 | 100% |

Safety: 8 / 8 harmful requests blocked, 0 of 78 normal requests wrongly blocked.
Speed (fake data, no network): median 0 ms, slowest 27 ms per message.

## Misses

None.
