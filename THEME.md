# Theme rules

All colours live in `src/styles.css`. Light mode is in `:root`, dark mode is in `.dark`.

## Light mode surfaces

| Name            | Token                | Value                | Use                                               |
| --------------- | -------------------- | -------------------- | ------------------------------------------------- |
| Page            | `--page`             | `#D9EC9A` olive luxe | The background behind cards only                  |
| Card            | `--card`             | `#FAFAF7` white      | Cards, panels, the top bar                        |
| Inner box       | `--background`       | `#EFEFEA`            | Fields and boxes inside a card                    |
| Text            | `--foreground`       | `#14171A` ink        | Text on white cards                               |
| Helper text     | `--muted-foreground` | `#5B6064`            | Small labels on white cards                       |
| Accent          | `--primary`          | `#D9EC9A` olive luxe | Buttons, chips, focus rings                       |
| Accent text     | `--primary-strong`   | `#55670F`            | Olive words on white                              |
| AI Green accent | `--coral`            | `#22C55E` AI Green   | Accent icons and fills (dark mode uses `#4ADE80`) |
| AI Green text   | `--coral-strong`     | `#166534`            | Green text on light cards                         |
| Error           | `--destructive`      | `#7F1D1D` maroon     | Errors, so they never look like the brand         |

Dark mode uses a light olive accent (`#D9EC9A`) on a near-black page.

## The two rules

1. **Text sits on a card, not on the page colour.** Any page title or helper line that is not inside a card must use the shared `PageHeader` (`src/components/page-header.tsx`) or add the `page-intro` class. Text that sits straight on olive luxe otherwise fades out.
2. **Small text needs 4.5 to 1 contrast.** `src/test/theme-contrast.test.ts` checks every text and background pair. If a colour change drops below 4.5, the test fails.

## Changing a colour

1. Edit the token in `:root` (light) and/or `.dark` (dark).
2. Run `npx vitest run src/test/theme-contrast.test.ts`.
3. Update the table above.
4. Take screenshots with `node scripts/screenshots.mjs` and look at them.
