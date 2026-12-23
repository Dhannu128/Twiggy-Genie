# Design

The order is a steel thali. Dishes land in its bowls as you add them, and the same plate follows the order to the door. Everything around it stays quiet.

## Rules

1. **A dish can be added with one tap.** Asking Genie and tapping both work, and both go through the same service rules.
2. **A colour has one job.** If something is beetroot, it can be pressed.
3. **Say what was left out.** When a diet or an allergy hides dishes, the screen says how many and why.
4. **Code draws the facts.** Prices, times, totals and the labels "Cheapest", "Fastest" and "Top rated" come from tool results, never from the model's sentence.
5. **One main button at a time.** While Genie waits for a yes, only the summary has the button that orders.
6. **No surprise at the end.** The summary gives the full price, the arrival time, the address and the diet check before the button.

## Colours

| Token | Value | Used for |
| --- | --- | --- |
| `--steel`, `--steel-light` | `#dde4e9`, `#f0f4f6` | The plate, the order panel, the user's messages |
| `--paper`, `--ink`, `--quiet` | `#fff`, `#2a1420`, `#62535c` | Page, text, secondary text |
| `--beet`, `--beet-deep`, `--beet-soft` | `#a3154f`, `#7f0d3c`, `#fbe6ee` | Things you can press |
| `--turmeric` | `#f2b21b` | Progress of an order, and stars |
| `--mint`, `--mint-soft` | `#146c43`, `#dcf1e4` | Vegetarian marks and safety |
| `--chilli` | `#b02a12` | Spice level, errors, non-vegetarian marks |

Type is Anek Latin with Anek Devanagari, one family drawn for both scripts, because people write to Genie in English, Hindi and Hinglish.

## Layout

- From 900px up, the chat is on the left and the thali on the right.
- Below that, the thali is a bar at the bottom that opens as a sheet. It appears only when there is a cart or an order on its way.
- Search results and menus are rows, not cards, so prices and times line up and can be compared.

## Where things are

| Screen part | File in `src/components` |
| --- | --- |
| First screen | `Welcome.tsx` |
| Chat and layout | `Chat.tsx`, `Message.tsx` |
| A dish that can be added | `DishRows.tsx`, `Stepper.tsx` |
| Thali, cart and checkout | `OrderPanel.tsx`, `Thali.tsx`, `DishArt.tsx` |
| Tracking | `OrderTracker.tsx` |
| Group order | `GroupShare.tsx`, `GroupMenu.tsx` |

## How it was checked

Every flow was run in a browser at 1440px and 390px, and the chat at 320px. axe finds no problems on the welcome, chat, menu, summary, tracking and account screens. A first order can be started with the keyboard alone, and motion stops for people who ask their system for less of it.

This was a review against published studies, not a test with real users. The labels and the first question are what such a test should look at first.
