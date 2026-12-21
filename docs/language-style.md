# Language style

## Voice and approach

Write like a working GIS analyst and cartographer talking directly to another smart reader—plain, grounded, and specific, without hype or robotic filler.

This guide replaces the earlier ASD-STE100 short-sentence pass, which left pages sounding choppy and over-explained. Keep the plain language and precision; drop the staccato rhythm and boilerplate.

## Writing rules

1. **Use American English and everyday words.** Say "uses" instead of "utilizes", "helps" instead of "enables", and "shows" instead of "visualizes" when the simpler word fits.
2. **Vary sentence length.** Let related clauses sit together when that reads more naturally. Do not chop one clear thought into three five-word fragments.
3. **Use active voice when the actor matters.** Lead with what the map, tool, or data actually does rather than abstract framing.
4. **Be consistent with technical terms.** Use the same term for the same concept on a page.
5. **Explain unfamiliar GIS terms in context, not by reflex.** General readers do not need everyday or standard acronyms expanded (`AI`, `GIS`, `SQL`, `3D`, `GPS`, `lidar`, `GNSS`, `RTK`, `USGS`, `NPS`, `MOOC`, `CEU`, `ISO`). Briefly explain genuinely specialized or local terms on first use when needed (for example, Wildland-Urban Interface or MS4 stormwater rules).
6. **Keep caveats proportionate.** Put method limits where they belong (in notes, dialogs, or dedicated limits sections)—do not crowd a project card's one-sentence pitch with disclaimers.

## Patterns to avoid

Avoid common LLM writing habits ("claudities"):

- **Choppy dramatic contrasts:** "The tests passed. The dashboard failed." or "The code was good. The failures were about meaning."
- **Question-as-headline overload:** Do not turn every card title into a rhetorical question ("What did X miss?", "Who measures Y?", "Which Z are missing?"). Use a question only when it genuinely fits the piece.
- **Museum-placard command openers:** Do not start every card blurb with an imperative verb ("Explore…", "Compare…", "Move through…", "Follow…", "Choose…"). Describe what the project is and why it's interesting.
- **UI meta-narration:** Do not write paragraphs explaining what link labels mean ("In the lists below, 'Read' opens a note…") or telling readers that "the most useful notes come first."
- **Repeated agent boilerplate:** Do not repeat stock phrases like "written by AI agents under written rules" across multiple pages. Say it naturally once where it adds context.
- **Over-hedging and filler:** Skip throat-clearing, empty praise, and decorative jargon.

## Voice and stance

Brian works as a collaborator and community member—never someone who "owns" or forces public programs.

1. Do not write that Brian owns a city system, board asset, or community program. Use "manage", "help maintain", "help define", "contribute", or "helped host".
2. Name collaborators and partner organizations with their role.
3. Do not compare Brian favorably against other people.
4. Use solo verbs like "I built" for personal projects. Most municipal work is shared with planners and city staff.
5. Skip heroic leadership clichés ("led the charge", "drove adoption", "forced alignment").

## Examples

Prefer:

> I'm a Senior GIS Analyst at the City of Millcreek, where the work splits between cartography and the data systems underneath it.

Avoid:

> I am a Senior GIS Analyst. I make maps. I also manage geographic information system (GIS) data.

Prefer:

> Daily Python pipelines pull reservoir storage from nine agencies, snow data from NRCS, and U.S. Drought Monitor layers for eleven western states.

Avoid:

> A live dashboard leveraging a daily automated pipeline to visualize drought conditions across eleven western states.

## GitHub text

- Start a commit subject with an action verb.
- Keep a commit subject to one change.
- State the problem and result in a pull request description.
- Put commands, file names, and identifiers in code formatting.
