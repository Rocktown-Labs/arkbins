# Operations simulator

A day-by-day model of ArkBins deliveries and pickups across Arkansas, with a few out-of-state jobs. It answers: how many crews (one driver and one van each) a day takes, what driving costs against revenue by region, how many totes, dollies and donation bins are out at once, and which booking rules save the most.

Run it with plain Python 3.12 (no packages):

```sh
# Optional: rebuild nodes.json from Census files and public OSRM drive times
G=https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2020_Gazetteer
curl -o pop_05.csv https://www2.census.gov/programs-surveys/popest/datasets/2020-2023/cities/totals/sub-est2023_5.csv
curl -o gaz_ar.txt $G/2020_gaz_place_05.txt
curl -o gaz_tn.txt $G/2020_gaz_place_47.txt
curl -o gaz_tx.txt $G/2020_gaz_place_48.txt
curl -o gaz_cty_05.txt $G/2020_gaz_counties_05.txt
python3 nodes.py

python3 sim.py     # runs scenarios.json, prints a summary, writes results.json
```

## Data

- Demand points: every Arkansas town of 5,000+ people is its own point; smaller towns and rural areas roll up to their county centre. Population is the Census 2023 city and county estimate (`sub-est2023_5.csv`); coordinates come from the Census 2020 Gazetteer.
- Drive times and miles: the public OSRM road router, point to point. HQ is the Searcy city centre.
- Out of state: Memphis TN, Texarkana TX and Dallas TX.
- Prices: `apps/server/src/order-policy.ts` (kits and weeks) and `packages/config/booking-coverage.ts` ($45 fee past 65 miles).

## How a day works

Each order is two jobs: a drop-off on its start day and a pickup when the rental ends. A job has a 2-hour arrival window from 6 AM to 8 PM. Jobs are routed from the hub with cheapest insertion: each job goes into the route where it adds the least cost, as long as every stop still lands in its window, the shift stays under 11 hours and the van holds no more than 160 totes (the van goes back to reload when it would). A job no van can reach in time opens a new route.

Policies compared:

| Policy | What changes |
| --- | --- |
| any day | Every town on every day, every 2-hour window. |
| zone days | Towns more than 90 minutes from the hub get two fixed days a week per direction, with an 8 AM to 6 PM window. Drop-off moves to the zone day at or before the start (extra days free); pickup to the zone day at or after the end. |
| zone days + NW hub | As above, plus a second hub in Springdale serving the towns closer to it. |
| hub + 4h windows | As above, with 4-hour windows everywhere instead of 2-hour ones. |

## Assumptions to tune with real data

- Kit mix: Small Home 50%, Apartment 25%, Large Home 15%, Mini 10%. Length: 14 days 60%, 7 days 15%, 21 days 10%, 30 days 10%, 28 days 5%.
- Window mix: mornings most popular (8 AM to noon is 44% of bookings). Friday and Saturday busiest.
- Stop time: drop-off 12 min + 0.2 min per tote; pickup 15 min + 0.35 min per tote.
- Costs: $25 an hour per driver, $0.70 a mile per van. Totes, stickers, card fees and overhead are not in the route cost.
- Commercial: a 30-unit complex in Conway from day 30, a 50-unit complex in Little Rock from day 60, a 120-unit complex in Jonesboro from day 90; half the units turn over each year, one Apartment kit per move. Scenario D adds a college move-out week in Conway: 40 Mini orders a day for 5 days.
- Demand: Arkansas has 1,205,987 households (Census 2020-2024); 87.4% of people lived in the same house a year earlier, so about 12.6% move each year (about 152,000 households).
  - A: 1% of Arkansas movers (1,520 orders a year).
  - B: 5% of movers (7,600 a year).
  - C: 1% of all Arkansas households (12,060 a year).
  - Out of state in every scenario: Memphis 2 a week, Texarkana TX and Dallas 1 a week each.

## Results (120 days simulated, first 30 dropped as warm-up, seed 7)

| Scenario | Orders/day | Crews/day avg | Crews/day 90th pct | Revenue/day | Route cost/day | Peak totes out |
| --- | --- | --- | --- | --- | --- | --- |
| A any day | 4.7 | 4.6 | 6 | $1,656 | $1,968 | 3,430 |
| A hub + 4h windows | 4.7 | 3.2 | 5 | $1,645 | $1,130 | 3,660 |
| B any day | 21.4 | 14.5 | 19 | $7,647 | $7,096 | 14,180 |
| B hub + 4h windows | 21.3 | 9.4 | 13 | $7,623 | $3,968 | 15,440 |
| C any day | 33.7 | 21.0 | 29 | $11,990 | $10,474 | 22,380 |
| C zone days | 33.4 | 14.9 | 29 | $11,863 | $7,401 | 24,910 |
| C zone days + NW hub | 33.6 | 14.0 | 20 | $11,943 | $5,912 | 23,980 |
| C hub + 4h windows | 33.6 | 13.1 | 19 | $11,943 | $5,778 | 23,980 |
| D (C + college week) hub + 4h | 36.2 | 13.4 | 19 | $12,340 | $5,915 | 23,980 |
| E (C, only within 90 min of Searcy) | 9.4 | 3.7 | 5 | $3,124 | $1,344 | 6,820 |
| F (C, capped at 10 crews per hub) | 33.6 | 11.9 | 16 | $11,943 | $5,354 | 23,980 |

Findings:

- Any day and any window across the whole state costs more to drive than it earns at low volume (A loses $312 a day on routes alone). Fixed zone days are what make far towns pay.
- A second hub in Northwest Arkansas cuts far-corner cost per job from $139 to $89 and the busy-day crew count from 29 to 20 at volume C.
- Dallas cannot be served from Searcy inside an 11-hour shift (6.5 hours each way). It needs a local partner or an overnight run. Memphis and Texarkana TX fit inside a shift.
- With a fixed fleet (F), about 9% of jobs find no crew. Slots have to close when the crews for that window are full, and big kits should count for more than small ones.
- Only about 28% of Arkansas lives within 90 minutes of Searcy (E against C).
- Totes out at once follow Little's law (orders per day × days out × totes per order). Even scenario A peaks near 3,700 totes, so 1,000 runs out in the first weeks.
