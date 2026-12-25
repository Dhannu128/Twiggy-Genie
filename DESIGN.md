# Design

A dark beetroot table, seen from above. Every dish is a photo on a steel plate, and the order is a steel thali: dishes land on it as you add them, and it follows the order to the door. Everything around the food stays quiet.

## Rules

1. **A dish can be added with one tap.** Asking Genie and tapping both work, and both go through the same service rules.
2. **A colour has one job.** If something is beetroot, it can be pressed.
3. **Say what was left out.** When a diet or an allergy hides dishes, the screen says how many and why.
4. **Code draws the facts.** Prices, times, totals and the labels "Cheapest", "Fastest" and "Top rated" come from tool results, never from the model's sentence.
5. **One main button at a time.** While Genie waits for a yes, only the summary has the button that orders.
6. **No surprise at the end.** The summary gives the full price, the arrival time, the address and the diet check before the button.
7. **Food first.** A new chat opens with dishes that suit the hour, the weather and the person, next to the box to ask for anything else. Looking around needs no model.

## Colours

Every token is one `light-dark()` pair in `src/app/globals.css`, so a screen has no separate dark styles. The app opens dark, because food stands out most there, until the person presses the sun in the bar. The plates stay steel in both themes, because they are objects and not surfaces.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--steel`, `--steel-light` | `#dde4e9`, `#f0f4f6` | `#33262f`, `#291c25` | The order panel, cards, the user's messages |
| `--table`, `--light`, `--card` | `#eef2f5`, `#ffffff`, `#fff` | `#1d0f18`, `#5a1c3d`, `#2c1a26` | The table, the light that falls on it, and dish cards |
| `--paper`, `--ink`, `--quiet` | `#fff`, `#2a1420`, `#62535c` | `#1d0f18`, `#f8edf1`, `#c3afb9` | Page, text, secondary text |
| `--beet`, `--beet-deep`, `--beet-soft` | `#a3154f`, `#7f0d3c`, `#fbe6ee` | `#ff9dc1`, `#ffb7d1`, `#4a1a30` | Things you can press |
| `--button`, `--button-deep` | `#a3154f`, `#7f0d3c` | `#bf1f62`, `#a3154f` | The main button, dark enough for white text in both themes |
| `--turmeric` | `#f2b21b` | `#f2b21b` | Progress of an order, and stars |
| `--mint`, `--mint-deep`, `--mint-soft` | `#146c43`, `#0d4a2d`, `#dcf1e4` | `#74d3a0`, `#c2efd5`, `#143527` | Vegetarian marks and safety |
| `--chilli`, `--egg` | `#b02a12`, `#8a5a00` | `#ff947d`, `#f0b84a` | Spice level, errors, and the marks for non-vegetarian and egg dishes |
| `--edge`, `--beet-edge` | `#8b98a3`, `#d8a3b8` | `#87717d`, `#8b4a66` | Borders of fields and of quiet buttons |

Type is Anek Latin with Anek Devanagari, one family drawn for both scripts, because people write to Genie in English, Hindi and Hinglish.

## Photos

- The dataset has none, so there is one free photo from Pexels for each of the 46 dishes, with its photographer in [CREDITS.md](public/dishes/CREDITS.md). None was taken from another app.
- A dish is always seen from above in a round steel plate. The table, the cards, the thali and past orders all use that one form.
- The plates beside the question are dishes that this person can eat, never a picture of something they avoid.
- A photo shows the kind of dish, and the home screen says so. The name, the diet mark and the allergens are always written next to it.
- The light on the table changes with the sky at the person's place.

## Layout

- From 900px up, the chat is on the left and the thali on the right.
- Below that, the thali is a bar at the bottom that opens as a sheet. It appears only when there is a cart or an order on its way.
- Search results and menus are rows, so prices and times line up and can be compared. The home screen shows the same dishes as cards, because there people look around and compare nothing yet.
- Beside the question, plates run off the edge of the table. On a phone they move above it, so the question never stands on a photo.
- Cards come in full rows: eight, or four when fewer dishes suit the moment. On a phone they are two across, and the kitchens scroll sideways.

## States

| Part | Waiting | Empty | Refused or failed |
| --- | --- | --- | --- |
| Home dishes | Eight blank cards | "Nothing open near you fits that", with what to try | The reason, and "Try again" |
| Add button | Disabled until the server answers | | The reason under the dish, scrolled into view. For another restaurant, "Clear it and add this" |
| Genie's reply | "Genie is thinking", then the step it is on | | What to check, and "Try again" |
| Summary | | | "Your thali has changed since this summary", and a new review button |
| Thali | | "Your thali is empty", and what will appear | The reason above the button |
| Weather | The hour decides | The hour decides | The hour decides |

A dish name wraps and is never cut. An allergen list is always shown in full. Icons without words have a name for screen readers, and every control is at least 44px high.

The keyboard keeps its place. "Add" turns into plus and minus, and a pressed answer disappears, so the focus moves to the same dish or to Genie's reply (`useKeepFocus.ts`). A screen reader hears what is on the thali after every change, and every finished reply.

## Where things are

| Screen part | File in `src/components` |
| --- | --- |
| First screen | `Welcome.tsx` |
| Home: plates, ideas, kitchens, dish cards | `Home.tsx`, `Table.tsx` |
| The photo of a dish | `DishPhoto.tsx`, `public/dishes` |
| Chat and layout | `Chat.tsx`, `Message.tsx`, `ThemeButton.tsx` |
| A dish that can be added | `DishRows.tsx`, `Stepper.tsx` |
| Thali, cart and checkout | `OrderPanel.tsx`, `Thali.tsx` |
| Tracking | `OrderTracker.tsx` |
| Group order | `GroupShare.tsx`, `GroupMenu.tsx` |

## How it was checked

On 25 December 2026 the welcome, home, cart, summary, tracking and account screens were run on the live site at 1440px and 390px, in the light and the dark theme. axe finds no problems on any of them, and nothing scrolls sideways that should not. A first order can be started with the keyboard alone, and motion stops for people who ask their system for less of it.

A second review the same day covered phones of 320px and 360px, a keyboard walk through every screen, and what a screen reader is told. It found and fixed six things: the keyboard lost its place after "Add" and after "Place order", nothing was read aloud when a dish was added, three of four "Add" buttons were narrow on phones, the profile page scrolled sideways, an old refusal stayed after the thali was emptied, and the theme button was too narrow.

This was a review against published studies, not a test with real users. The labels and the first question are what such a test should look at first.
