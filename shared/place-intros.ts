/**
 * Reviewed unique intros for the 31 proposed launch places (#119/#135).
 *
 * Written Jan 1, 2027 from the committed pool evidence record
 * (data/pool-evidence.json, snapshot evidence-2027-01-01-v3): modelled
 * price range from the ACS 2020-2024 median trended with FHFA county
 * prices, median property tax anchor, insurance anchor, and utilities
 * basket. Figures are rounded to the nearest thousand or dollar as
 * shown. Every intro must pass introGateFailures in shared/launch-set.ts
 * against every other intro (55-90 words, 3+ numeric facts, vintage
 * named, no banned steering language, no em dashes, pairwise 5-word
 * shingle Jaccard at most 0.20); tests pin that.
 *
 * These intros render only on the existing tool-only, noindex featured
 * pages. They do not make any place launch-ready or indexable: that
 * still needs launchReady, every gate, and Donray launch approval.
 */
export const PLACE_INTROS: Readonly<Record<string, string>> = {
  "albany-ny":
    "Albany models near $260,000 to $276,000 for the median-priced owner home, from the ACS 2020-2024 median trended with FHFA county prices. Property tax is the heavy line: the median anchor is about $5,091 a year, well above the insurance anchor near $944. Utilities add roughly $398 a month below the owning total. Enter your budget and cash to see both totals against that tax load.",
  "allentown-pa":
    "In Allentown the ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $234,000 to $249,000. Property tax is the line to watch: the median anchor is about $3,829 a year, with utilities near $389 a month and insurance near $937 a year. Culdei compares your monthly budget and cash on hand against that full owning cost, not the price alone.",
  "atlanta-ga":
    "Atlanta's modelled range runs about $460,000 to $483,000, built from the ACS 2020-2024 median home value and FHFA county price trend. The median property tax anchor is roughly $4,231 a year and insurance about $1,379, while the utilities basket sits near $347 a month. That mix makes the loan payment the deciding line for most budgets. Check your monthly budget and cash against both totals here.",
  "austin-tx":
    "Austin is one of the pricier candidates: the ACS 2020-2024 median trended with FHFA county prices models roughly $521,000 to $537,000. Texas property tax shows up in the anchor, about $8,024 a year at the median, the highest tax figure in this set. Utilities run lower, near $316 a month. Your cash decides the down payment, so test both your budget and your cash before judging the price.",
  "boise-id":
    "Boise models around $503,000 to $514,000 from the ACS 2020-2024 median and the FHFA county trend, a narrow range for a mid-size metro. The median property tax anchor is about $2,883 a year and insurance near $902, so carrying costs stay modest next to the loan. Utilities add about $297 a month. Enter a monthly budget and cash amount to see whether the payment, not the price, fits.",
  "charleston-sc":
    "Charleston carries the widest modelled range among the larger candidates, about $579,000 to $621,000 from the ACS 2020-2024 median trended with FHFA county prices. Property tax is comparatively light at a median anchor near $2,214 a year, but insurance runs about $1,952. Utilities sit near $382 a month. Because the range is wide, your entered price and cash matter more here than in tighter markets.",
  "charlotte-nc":
    "Charlotte's ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $430,000 to $440,000 with a tight uncertainty band. The median property tax anchor is about $2,808 a year, insurance about $1,220, and utilities roughly $343 a month. Those steady running costs mean the verdict mostly turns on your loan size. Put in your budget and cash to see the lender total and the full owning total.",
  "cleveland-oh":
    "Cleveland models far below most candidates, roughly $113,000 to $120,000 from the ACS 2020-2024 median trended with FHFA county prices. The median property tax anchor is about $1,759 a year and insurance near $939, so monthly carrying costs stay low even before utilities near $370 a month. Cash needed to buy is the interesting question here. Check what your budget and cash actually cover.",
  "colorado-springs-co":
    "Colorado Springs has the narrowest uncertainty band in the set, about $461,000 to $467,000 from the ACS 2020-2024 median and FHFA county trend. Property tax is light, a median anchor near $1,765 a year, while insurance runs about $1,787. Utilities add roughly $354 a month below the owning total. With numbers this steady, your budget and cash inputs drive the answer almost entirely.",
  "columbus-oh":
    "Columbus models near $278,000 to $286,000, from the ACS 2020-2024 median home value trended with FHFA county prices. The median property tax anchor is about $3,341 a year, insurance near $1,001, and the utilities basket about $356 a month. That puts tax ahead of insurance by a wide margin in the monthly picture. Enter your budget and cash to compare both totals against your own limits.",
  "fresno-ca":
    "Fresno's modelled range is about $401,000 to $412,000, based on the ACS 2020-2024 median trended by FHFA county prices. Property tax anchors near $2,723 a year at the median and insurance near $1,157, but utilities are the standout at roughly $446 a month, estimated at state level. That utilities figure sits below the owning total unless you include it. Test your budget and cash with that in mind.",
  "indianapolis-in":
    "Indianapolis models around $243,000 to $248,000 from the ACS 2020-2024 median and the FHFA county price trend, one of the narrower ranges here. The median property tax anchor is about $2,037 a year and insurance about $1,199. Utilities run near $392 a month. Modest price plus modest tax makes cash to buy the swing factor. See how your budget and cash line up.",
  "kansas-city-mo":
    "Kansas City, Missouri models near $266,000 to $273,000 using the ACS 2020-2024 median trended with FHFA county prices; this page is the Missouri side only. The median property tax anchor is about $2,671 a year, insurance about $1,638, and utilities roughly $392 a month. Insurance is a bigger share here than in many candidates. Enter your budget and cash for both monthly totals.",
  "milwaukee-wi":
    "Milwaukee's ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $210,000 to $217,000. Running costs tell the other half: property tax anchors about $3,668 a year at the median and utilities near $445 a month, among the highest baskets in this set. Insurance is lower, near $952 a year. Judge it on the full monthly picture with your budget and cash.",
  "minneapolis-mn":
    "Minneapolis models about $370,000 to $379,000 from the ACS 2020-2024 median home value and FHFA county trend. The median property tax anchor is roughly $4,339 a year and insurance about $1,678, both above the middle of this candidate set. Utilities are lighter, near $330 a month. That tax and insurance load is why the owning total runs well above the loan payment. Check both against your numbers.",
  "nashville-tn":
    "Nashville's modelled range sits near $438,000 to $450,000, from the ACS 2020-2024 median trended with FHFA county prices. Property tax is comparatively light at a median anchor of about $2,472 a year, with insurance near $1,324 and utilities about $343 a month. The loan itself dominates the monthly cost here. Your cash decides how much of that price you borrow, so test both inputs.",
  "new-orleans-la":
    "New Orleans models lower than its ACS 2020-2024 median suggests once FHFA county prices trend it, landing near $286,000 to $299,000. Insurance is the story: the anchor is about $3,333 a year, the highest in this set, against a median property tax anchor near $2,606. Utilities, estimated at state level, run about $404 a month. Enter your budget and cash to see that insurance line in full.",
  "newark-nj":
    "Newark models around $428,000 to $454,000 from the ACS 2020-2024 median trended with FHFA county prices, a wider band than most large metros here. New Jersey property tax dominates the running costs: the median anchor is about $7,262 a year. Insurance adds roughly $1,551 and utilities near $407 a month. The monthly verdict here is as much a tax question as a price question.",
  "omaha-ne":
    "Omaha's ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $265,000 to $270,000 with a tight range. Property tax anchors high for the price, about $4,128 a year at the median, and insurance near $1,833. Utilities add roughly $388 a month below the owning total. That carrying-cost load is the thing to test against your monthly budget and cash.",
  "orlando-fl":
    "Orlando models near $427,000 to $449,000 from the ACS 2020-2024 median home value trended with FHFA county prices. The median property tax anchor is about $3,213 a year, while insurance runs higher at roughly $1,977, a Florida pattern in this data. Utilities sit near $352 a month. Because insurance moves the monthly total, check the full owning figure against your budget, not just the loan.",
  "phoenix-az":
    "Phoenix is modelled from the Census ACS 2020-2024 median home value trended with FHFA county prices, giving a current range near $448,000 to $456,000 before any listing is considered. The median property tax anchor is about $1,850 a year and the utilities basket about $391 a month, so the monthly question here is mostly the loan itself. Enter your budget and cash to see both totals.",
  "raleigh-nc":
    "Raleigh models about $450,000 to $467,000 using the ACS 2020-2024 median and the FHFA county price trend. The median property tax anchor is roughly $3,048 a year, insurance about $1,278, and utilities near $346 a month. None of the running-cost lines is extreme for the price, so your down payment choice carries the verdict. Put in your budget and cash to see both monthly totals.",
  "richmond-va":
    "Richmond's modelled range runs near $387,000 to $404,000, built from the ACS 2020-2024 median trended with FHFA county prices. Property tax anchors about $3,150 a year at the median and insurance near $1,172, with utilities roughly $390 a month. That balance makes the cash side, down payment plus closing and reserve, worth checking as carefully as the payment. Test your own budget and cash here.",
  "sacramento-ca":
    "Sacramento is among the pricier candidates, modelling near $509,000 to $527,000 from the ACS 2020-2024 median trended by FHFA county prices. The median property tax anchor is about $3,842 a year and insurance near $1,135. Utilities, estimated at state level, add roughly $364 a month below the owning total. With a price this size, cash available changes the loan a lot, so enter both numbers.",
  "salt-lake-city-ut":
    "Salt Lake City models high and wide, about $565,000 to $596,000 from the ACS 2020-2024 median home value and FHFA county trend. Running costs run the other way: the median property tax anchor is near $2,729 a year, insurance about $983, and utilities roughly $285 a month, the lightest basket here. The price is the hurdle, not the carrying costs. See what your budget and cash cover.",
  "scranton-pa":
    "Scranton models lower than most candidates: the ACS 2020-2024 median trended with FHFA county prices lands near $176,000 to $185,000. The offset is running cost, with a median property tax anchor near $3,224 a year and a utilities basket near $440 a month. Insurance adds about $1,076 a year. Check whether your budget and cash cover the whole monthly picture, not just the price.",
  "spokane-wa":
    "Spokane's ACS 2020-2024 median, trended by FHFA county prices, models a typical home near $382,000 to $391,000. The median property tax anchor is about $2,947 a year and insurance near $1,055. Utilities run higher, roughly $405 a month at county level, and sit below the owning total unless you include them. Enter your monthly budget and cash to judge the full cost, utilities included or not.",
  "st-louis-mo":
    "St. Louis models near $203,000 to $217,000 from the ACS 2020-2024 median home value trended with FHFA county prices, a wider band for its size. The median property tax anchor is about $2,033 a year, insurance roughly $1,427, and utilities near $370 a month. Low price plus moderate tax puts the focus on cash needed to buy. Check your budget and cash against both totals.",
  "syracuse-ny":
    "Syracuse has one of the widest modelled ranges relative to price, about $162,000 to $175,000 from the ACS 2020-2024 median and FHFA county trend, after strong county price growth. Property tax anchors near $3,210 a year at the median, high against that price, with utilities about $398 a month. Insurance is light, near $857. The tax line decides more here than the loan does.",
  "tampa-fl":
    "Tampa models around $459,000 to $478,000 using the ACS 2020-2024 median trended with FHFA county prices. Insurance is the line to watch: the anchor is about $2,208 a year, second highest in this set, against a median property tax anchor near $3,264. Utilities add roughly $375 a month. Enter your budget and cash to see the owning total with that insurance cost included.",
  "wilmington-de":
    "Wilmington carries the widest uncertainty band of the 31, modelling near $248,000 to $270,000 from the ACS 2020-2024 median trended by FHFA county prices. The median property tax anchor is light at about $1,864 a year and insurance near $956, while utilities run about $400 a month. That wide range is named on the page, so test your budget and cash across it, not at one point.",
};
