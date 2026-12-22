# Site review, 2026-12-21

## Method

- A check of 100 HTML pages for internal links, anchors, share tags, menus, and footers, plus 244 external addresses.
- A load of each page at 390 CSS pixels to find missing images, script errors, and sideways scroll.
- Lighthouse accessibility, best practices, and SEO checks on ten page types.
- A phone load trace of three live pages on a slow 4G profile.
- A keyboard test of the menu and the new Notes search.

The preview command `python3 -m http.server` can send `.mjs` files with the wrong type on Windows. The image viewer then does not load. Use a different static server there.

## Fixed in this branch

- The bristlecone page had an old menu with seven links and no footer. It now has the shared menu and footer.
- Five more pages mark the current section in the menu.
- Footers link to the contact section and use one tagline. The long index pages have a link to the top.
- Eight map pages now have the share tags and icons that they did not have. A shared link shows an image.
- The previous and next links on the 30 notes for 2026 are in the HTML. A script added them before, and the page moved down. Layout shift on three sample notes fell from between 0.15 and 0.19 to 0.
- The same notes have previous and next links at the end.
- The Notes page has a search.
- Each 2024 note lists the other 11 maps. Each of 17 standalone notes lists three related notes.
- Links inside paragraphs on the Projects and Notes pages have an underline (axe: link-in-text-block).
- The 404 page links to the notes.
- The keyboard focus outline on the home and Involvement pages is dark again. A rule for the old challenge band made it pale teal.

## Decisions for the owner

| Item | Facts |
| --- | --- |
| Published size | The files total 1,064 MB, which is at the 1 GB limit that GitHub states for a Pages site. The total was 710 MB on December 1. Deploys still work. The deploy file was 962 MB on December 21. |
| What can move to Cloudflare R2 | The two 4K films are 93 MB. The first Subway model has one copy for the note, 60 MB, and one for the explorer, 72 MB. Both are in use. The fallback parts of the second Subway model are 42 MB. |
| Two color themes | The index pages use the paper and ink colors. The notes, the Involvement page, and the 404 page use the older blue colors. |
| Bristlecone page | It has a home page card, but `noindex` keeps it out of search results. |
| Where Utah gets dark | It has no card on the home page. |
| Meta descriptions | Ten are longer than 160 characters. |

## Checked, no change needed

- No internal link is broken. Four links to places in the Where Utah gets dark scene have no matching `id`, but the scene reads the place from the address.
- External addresses that fail in a script are from sites that refuse scripts, such as DOI publishers and the National Park Service. They were not all opened in a browser.
- Each full-screen map has a link back to the site.
- The Lines Moved Too pages come from a script. This review did not change them.
