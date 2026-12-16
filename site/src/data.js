/* Every factor the calculator uses, with its range and where it comes from.
   Research date: 2026-12-15.  The research folder in the repo holds the full sourcing. */
const DATA = {
  asOf: "2026-12-15",

  /* ---------- AI video models ----------
     gpuWh: GPU-only watt-hours per generated second at the model's reference resolution.
     resFactor: multiplier on gpuWh for each resolution (reference = 1).
     price: USD per generated second at list price, with the cheapest heavy-use subscription
     and the priciest mainstream reseller as the range. */
  models: {
    seedance25: {
      label: "Seedance 2.5",
      maker: "ByteDance",
      region: "johor",
      audio: "Native audio included",
      maxClip: 30,
      gpuWh: { lo: 5, c: 18, hi: 40 },
      resolutions: {
        "480p": { resFactor: { lo: 0.35, c: 0.57, hi: 0.69 }, price: { lo: 0.06, c: 0.103, hi: 0.2205 } },
        "720p": { resFactor: { lo: 1, c: 1, hi: 1 }, price: { lo: 0.13, c: 0.231, hi: 0.473 } },
        "1080p": { resFactor: { lo: 1.44, c: 1.76, hi: 2.87 }, price: { lo: 0.32, c: 0.569, hi: 1.164 } },
        "4K": { resFactor: { lo: 1.8, c: 4.66, hi: 17.4 }, price: { lo: 0.914, c: 0.914, hi: 1.84 } },
      },
      defaultRes: "720p",
      note: "Energy at 720p is estimated from reseller timing, comparison with Seedance 1.5, and a price and margin check.  Higher-resolution energy uses modeled scaling.  BytePlus offers 4K output and a separate 480p Draft workflow.",
    },
    minimaxH3: {
      label: "MiniMax H3",
      maker: "MiniMax",
      region: "china",
      audio: "Native stereo audio included",
      maxClip: 15,
      gpuWh: { lo: 2, c: 7, hi: 20 },
      resolutions: {
        "768p": { resFactor: { lo: 1, c: 1, hi: 1 }, price: { lo: 0.047, c: 0.08, hi: 0.10 } },
        "2K": { resFactor: { lo: 1.2, c: 1.5, hi: 2.5 }, price: { lo: 0.077, c: 0.13, hi: 0.15 } },
      },
      defaultRes: "768p",
      note: "Anchored on MiniMax's own benchmark for its open-weight H3 model (74 s on 4 H200 GPUs for 5 s at 768p), less the sparse attention MiniMax uses in production.",
    },
    minimaxH3Max: {
      label: "MiniMax H3 Max",
      maker: "MiniMax and fal",
      region: "us",
      audio: "Native audio included",
      maxClip: 15,
      gpuWh: { lo: 0.6, c: 1.5, hi: 3.5 },
      resolutions: {
        "480p": { resFactor: { lo: 0.19, c: 0.3, hi: 0.5 }, price: { lo: 0.027, c: 0.05, hi: 0.05 } },
        "768p": { resFactor: { lo: 1, c: 1, hi: 1 }, price: { lo: 0.047, c: 0.08, hi: 0.08 } },
        "1080p": { resFactor: { lo: 1.1, c: 1.25, hi: 1.6 }, price: { lo: 0.16, c: 0.16, hi: 0.16 } },
      },
      defaultRes: "768p",
      note: "fal reports about 2.5 seconds of denoising for a five-second 768p clip.  Longer clips use more compute per generated second in fal's tests.  The actual serving facility is undisclosed, so we use a US data-center scenario.",
    },
    happywan: {
      label: "HappyWan",
      maker: "Alibaba",
      region: "singapore",
      audio: "Native audio included",
      maxClip: 45,
      gpuWh: { lo: 3, c: 10, hi: 35 },
      resolutions: {
        "480p": { resFactor: { lo: 0.35, c: 0.57, hi: 0.69 }, price: { lo: 0.041256, c: 0.05, hi: 0.05 } },
        "720p": { resFactor: { lo: 1, c: 1, hi: 1 }, price: { lo: 0.082513, c: 0.1, hi: 0.1 } },
        "1080p": { resFactor: { lo: 1.44, c: 1.76, hi: 2.87 }, price: { lo: 0.165025, c: 0.2, hi: 0.2 } },
      },
      defaultRes: "720p",
      note: "GPU energy is a proxy estimate.  We use Alibaba Cloud's Singapore International endpoint as the grid scenario.  Input video adds a charge.",
    },
    pixverseV7: {
      label: "PixVerse V7",
      maker: "PixVerse",
      region: "singapore",
      audio: "Native audio included",
      maxClip: 60,
      gpuWh: { lo: 1, c: 5, hi: 19 },
      resolutions: {
        "480p": { resFactor: { lo: 0.35, c: 0.57, hi: 0.69 }, price: { lo: 0.0256, c: 0.035555555555555556, hi: 0.035555555555555556 } },
        "720p": { resFactor: { lo: 1, c: 1, hi: 1 }, price: { lo: 0.0512, c: 0.07111111111111111, hi: 0.07111111111111111 } },
        "1080p": { resFactor: { lo: 1.44, c: 1.76, hi: 2.87 }, price: { lo: 0.1024, c: 0.14222222222222222, hi: 0.14222222222222222 } },
        "2K": { resFactor: { lo: 1.87, c: 2.64, hi: 6.06 }, price: { lo: 0.192, c: 0.26666666666666666, hi: 0.26666666666666666 } },
      },
      defaultRes: "720p",
      note: "Energy is estimated from PixVerse's 480p timing disclosure and open-model benchmarks.  Up to 60 seconds is a beta option.  Singapore is a grid scenario because PixVerse does not report where this video runs.",
    },
  },

  /* ---------- Data-center factors ---------- */
  hostMultiplier: { lo: 1.15, c: 1.43, hi: 2.1 },   // CPU, memory, and idle capacity on top of GPU energy (before PUE)
  gpuKw: 0.63,                                        // average draw of one H100/H200-class GPU during diffusion (0.9 × 700 W)
  embodiedKgPerGpuHour: { lo: 0.006, c: 0.03, hi: 0.055 },
  training: { lo: 0.01, c: 0.05, hi: 0.3 },           // share added for training the model, spread over its lifetime use

  regions: {
    johor: { label: "Johor, Malaysia", why: "Johor is the BytePlus routing scenario used here.  Other Seedance API partners may serve the model elsewhere.", grid: { lo: 0.602, c: 0.74, hi: 0.8 }, pue: { lo: 1.15, c: 1.3, hi: 1.5 }, wueOn: { lo: 0.12, c: 0.5, hi: 1.9 }, wueOff: { lo: 1.2, c: 1.7, hi: 3.9 } },
    china: { label: "Mainland China", why: "Mainland China is the grid scenario used for the direct MiniMax API.  MiniMax does not identify the data center for an individual request.", grid: { lo: 0.404, c: 0.53, hi: 0.65 }, pue: { lo: 1.15, c: 1.3, hi: 1.5 }, wueOn: { lo: 0.14, c: 0.57, hi: 1.63 }, wueOff: { lo: 1.5, c: 3.0, hi: 6.0 } },
    us: { label: "United States (hyperscale)", why: "A US hyperscale grid scenario for provider routes whose facility has not been disclosed.", grid: { lo: 0.35, c: 0.384, hi: 0.416 }, pue: { lo: 1.08, c: 1.12, hi: 1.2 }, wueOn: { lo: 0.12, c: 0.55, hi: 1.15 }, wueOff: { lo: 2.4, c: 3.1, hi: 5.0 } },
    singapore: { label: "Singapore (grid scenario)", why: "Alibaba Cloud offers a Singapore endpoint.  For PixVerse V7 this is an illustrative location.", grid: { lo: 0.35, c: 0.4, hi: 0.5 }, pue: { lo: 1.15, c: 1.3, hi: 1.5 }, wueOn: { lo: 0.12, c: 0.5, hi: 1.9 }, wueOff: { lo: 1.2, c: 1.7, hi: 3.9 } },
    nordics: { label: "Nordics", why: "A low-carbon grid, for comparison.", grid: { lo: 0.028, c: 0.045, hi: 0.114 }, pue: { lo: 1.08, c: 1.12, hi: 1.2 }, wueOn: { lo: 0.02, c: 0.09, hi: 0.3 }, wueOff: { lo: 1.5, c: 4.5, hi: 6.7 } },
  },

  /* ---------- How people actually use AI video ----------
     genPerFinished: generated seconds per finished second (low / typical / high).
     laborDaysPerMin: person-days of human work per finished minute. */
  styles: {
    microdrama: { label: "Industrial micro-drama", takes: "1–3 takes per kept shot", genPerFinished: { lo: 3, c: 5, hi: 8 }, laborDaysPerMin: 0.3, example: "Chinese AI short-drama studios, 2026" },
    solo: { label: "Prepared solo creator", takes: "2–4 takes per kept shot", genPerFinished: { lo: 4, c: 8, hi: 30 }, laborDaysPerMin: 0.45, example: "Lost Garden: 21 minutes in 75 hours" },
    pro: { label: "Professional ad or music video", takes: "13–27 takes per kept shot", genPerFinished: { lo: 30, c: 80, hi: 110 }, laborDaysPerMin: 5, example: "Kalshi NBA Finals ad: 300–400 generations for 15 clips" },
    feature: { label: "AI feature film", takes: "About 64 takes per kept shot", genPerFinished: { lo: 60, c: 160, hi: 250 }, laborDaysPerMin: 2.2, example: "Hell Grind: 61,000 reported generations for 960 shots.  Sanxingdui: Future Past: nearly 100 people and more than RMB 10 million reported." },
    flagship: { label: "Flagship brand campaign", takes: "Hundreds to thousands of takes per kept shot", genPerFinished: { lo: 500, c: 2000, hi: 6000 }, laborDaysPerMin: 1000, example: "Coca-Cola 2025: 70,000 clips for about 20 shots" },
  },

  /* ---------- Conventional productions (benchmarks) ----------
     t: tCO2e per project.  scope: "full" (albert, AdGreen, Carbon'Clap style) or "pear"
     (US studio benchmark: fuel, utilities, flights without radiative forcing, hotels only). */
  productions: {
    micro: { label: "Micro shoot", detail: "1–2 days, a small local crew", minutes: 2, t: { lo: 0.1, c: 0.29, hi: 1 }, scope: "full", cost: { lo: 1500, c: 5000, hi: 12000 }, days: 1.8, crew: 8, source: "AdGreen 2022, projects under 1 t (mean 0.29 t, median 0.19 t)" },
    musicVideo: { label: "Local music video", detail: "2 days, about 20 people", minutes: 3.5, t: { lo: 0.6, c: 0.9, hi: 2 }, scope: "full", cost: { lo: 5000, c: 15000, hi: 30000 }, days: 2, crew: 20, source: "Our own estimate using UK government emission factors; Carbon'Clap's average for music and corporate videos is 2 t" },
    commercial: { label: "Commercial, typical", detail: "1–3 days, AdGreen median", minutes: 0.5, t: { lo: 0.3, c: 0.75, hi: 4.5 }, scope: "full", cost: { lo: 25000, c: 75000, hi: 150000 }, days: 2, crew: 30, source: "AdGreen 2022–24 median project 0.75 t" },
    commercialHigh: { label: "Commercial, high budget", detail: "£250k or more per shoot day", minutes: 0.5, t: { lo: 14, c: 24.6, hi: 75 }, scope: "full", cost: { lo: 350000, c: 750000, hi: 2000000 }, days: 3, crew: 60, source: "AdGreen 2025 budget brackets (£250–500k per day: 24.6 t; £500k+: 75 t)" },
    shortFilm: { label: "Short film", detail: "About 10 minutes", minutes: 10, t: { lo: 2, c: 8, hi: 20 }, scope: "full", cost: { lo: 6000, c: 25000, hi: 60000 }, days: 5, crew: 20, source: "Ecoprod Carbon'Clap 2024, short fiction average 8 t" },
    tvEpisode: { label: "One-hour TV drama episode", detail: "About 50 minutes", minutes: 50, t: { lo: 77, c: 128.6, hi: 398 }, scope: "pear", cost: { lo: 3800000, c: 6000000, hi: 15000000 }, days: 8, crew: 150, source: "Sustainable Entertainment Alliance 2023–24: 128.6 t per episode" },
    indieFeature: { label: "Indie feature", detail: "About 100 minutes", minutes: 100, t: { lo: 77, c: 150, hi: 271 }, scope: "full", cost: { lo: 1000000, c: 3000000, hi: 6000000 }, days: 25, crew: 60, source: "General estimate for a typical indie, 150 t, between Screen Ireland's average of 77 t and the French indie average of 271 t (Ecoprod Carbon'Clap 2024, from films with an average budget of €7.0M)" },
    tentpole: { label: "Studio tentpole", detail: "About 130 minutes", minutes: 130, t: { lo: 1732, c: 2444, hi: 2962 }, scope: "pear", cost: { lo: 150000000, c: 250000000, hi: 430000000 }, days: 70, crew: 500, source: "Sustainable Entertainment Alliance 2023–24 tentpole bands; excludes VFX rendering" },
  },
  pearToFull: { lo: 1.15, c: 1.3, hi: 1.5 },   // assumption: the US benchmark leaves out food, materials, waste, post, and flight RF

  /* ---------- Bottom-up factors for a custom shoot (UK DESNZ 2026 unless noted) ---------- */
  factors: {
    flightLongEconomy: 0.14165,   // kg per passenger-km with radiative forcing, plus upstream fuel
    flightLongBusiness: 0.41077,
    flightShortEconomy: 0.14825,
    carKm: 0.2099,                  // average car per km, plus upstream fuel
    vanKm: 0.25716,
    truckKm: 0.49944,
    dieselKgPerL: 3.28564,
    dieselKwhPerL: 9.93,
    genLPerDay: { small: 88, large: 230 },
    gridKgPerKwh: { uk: 0.13096, us: 0.35, ladwp: 0.229, eu: 0.21 },
    hotelNight: { uk: 10.4, us: 16.1, canada: 7.4, france: 6.7, southAfrica: 51.4, japan: 39 },
    mealKg: { mixed: 2.7, vegetarian: 0.8, beef: 9.9 },
    timberKgPerT: 269.5,
    steelKgPerT: 3824,
    landfillWoodKgPerT: 925,
    waterLPerPersonDay: 94,               // Raised by Wolves S2, a published production water figure
    vfxShotKwh: { simple: 150, typical: 1500, hero: 5000 },
    vfxGrid: 0.35,
  },


  /* ---------- Scenes: what one scene adds to a shoot that's already happening ----------
     practical and vfx are kg CO2e {lo, c, hi}.  seconds is the finished screen time the scene
     produces.  takes is generated seconds per finished second for this kind of shot. */
  scenes: [
    { key: "explosion", title: "Bus explosion", seconds: 5, takes: { lo: 10, c: 30, hi: 100 },
      practical: { lo: 794, c: 2124, hi: 6682 }, practicalLabel: "Practical explosion day", practicalShort: "Practical", practicalNoun: "a practical explosion day",
      vfx: { lo: 280, c: 525, hi: 1225 }, vfxLabel: "CG explosion shot", vfxShort: "CG", vfxNoun: "a CG explosion shot",
      body: ["The fireball is actually the small part.  The biggest film explosion on record, in <i>Spectre</i>, burned 8,418 liters of kerosene (about 26 metric tons of CO2e), which is under 1% of a tentpole's footprint.  A typical bus gag adds crew and effects vehicles, a generator, and trucks for an extra day.",
             "The destroyed vehicle is the swing factor.  Building a new 12 m bus emits about 37 metric tons of CO2e, but a bus that's already headed for scrap arguably counts as zero, which is how we count it here."],
      cost: "Practical: $10k–$11k for the stunt team, safety officer, and permits, plus an extra unit day ($15k–$120k on an indie, $315k–$1.6M on a studio film).  CG: $5k–$50k per destruction shot." },
    { key: "chase", title: "Car chase day", seconds: 30, takes: { lo: 15, c: 40, hi: 120 },
      practical: { lo: 1000, c: 2390, hi: 6000 }, practicalLabel: "One practical chase day", practicalShort: "Practical", practicalNoun: "a practical chase day",
      vfx: { lo: 700, c: 1500, hi: 5800 }, vfxLabel: "CG chase, same screen time", vfxShort: "CG", vfxNoun: "a CG chase",
      body: ["A chase day means picture cars in multiples, precision drivers, camera cars, road closures, and police.  <i>Furious 7</i> wrecked more than 230 cars, which is about 1,650 metric tons of CO2e if you count them as new.",
             "Continuity from shot to shot is AI's weak spot, so you can expect more takes here than you'd need for a single wide shot."],
      cost: "Practical: road closures from $312 per location plus police at $67–$78 an hour, before picture cars and crew.  CG: $3k–$50k per shot." },
    { key: "crowd", title: "Crowd of 500 extras", seconds: 15, takes: { lo: 5, c: 10, hi: 30 },
      practical: { lo: 2000, c: 5000, hi: 12500 }, practicalLabel: "500 extras for a day", practicalShort: "Real extras", practicalNoun: "a day with 500 real extras",
      vfx: { lo: 108, c: 300, hi: 906 }, vfxLabel: "Digital crowd, 3 shots", vfxShort: "Digital crowd", vfxNoun: "a digital crowd",
      body: ["Crowds cost carbon because of travel, meals, and holding areas, which comes out to about 10 kg per extra per day.  Beef versus vegetarian catering alone is a 6–12× difference per meal.",
             "Foreground interaction still favors real people, so the usual fix is to shoot a small real crowd and extend it digitally."],
      cost: "Practical: about $140k–$150k a day in SAG-AFTRA wages and benefits for 500 background actors, before meals, wardrobe, and holding.  CG: $1k–$25k per crowd shot." },
    { key: "aerial", title: "Helicopter aerial day", seconds: 25, takes: { lo: 2, c: 5, hi: 20 },
      practical: { lo: 1750, c: 2917, hi: 5830 }, practicalLabel: "Helicopter day", practicalShort: "Helicopter", practicalNoun: "a helicopter day",
      vfx: { lo: 20, c: 33, hi: 60 }, vfxLabel: "Drone day instead", vfxShort: "Drone", vfxNoun: "a drone day",
      body: ["A typical camera helicopter (the Airbus H125) burns about 190 liters of jet fuel an hour, which is about 580 kg of CO2e per flight hour.  A drone cuts about 99% of that, so AI's extra savings over a drone are pretty small.",
             "Helicopters still win for altitude, speed, restricted airspace, and heavy camera payloads."],
      cost: "Helicopter: $8k–$30k a day all-in.  Drone with crew: $2.5k–$8.5k.  Stock clip: $55–$499." },
    { key: "abroad", title: "Establishing shots abroad", seconds: 15, takes: { lo: 5, c: 10, hi: 50 },
      practical: { lo: 9900, c: 15941, hi: 46300 }, practicalLabel: "5 crew, London to Cape Town, a week", practicalShort: "Travel", practicalNoun: "flying a crew abroad",
      vfx: { lo: 240, c: 500, hi: 900 }, vfxLabel: "3 matte paintings", vfxShort: "Matte paintings", vfxNoun: "three matte paintings",
      body: ["Flying five crew from London to Cape Town for a week comes out to about 16 metric tons of CO2e in economy, and about 42 in business class.  Flights make up 65% of all emissions on ad shoots that fly.",
             "This is the strongest case for AI (and stock footage), as long as the generated shot actually replaces the trip instead of adding to it."],
      cost: "Practical: tens of thousands of dollars in travel.  Matte painting: $5k–$25k per shot.  Stock: $55–$499 per clip." },
    { key: "set", title: "Large period set", seconds: 120, takes: { lo: 10, c: 30, hi: 100 },
      practical: { lo: 30000, c: 57000, hi: 103000 }, practicalLabel: "Physical build", practicalShort: "Physical set", practicalNoun: "a physical set build",
      vfx: { lo: 3000, c: 9450, hi: 28000 }, vfxLabel: "LED volume, 10 days", vfxShort: "LED volume", vfxNoun: "10 days on an LED volume",
      body: ["What happens to a set afterward matters just as much as what it's made of.  Sending 50 metric tons of set timber to a landfill nearly doubles an example build's footprint, while recycling it adds almost nothing.",
             "LED volumes replace most of the physical build but use a lot of electricity (Sony measured one six-day shoot at about 16,000 kWh, about three times its own estimate from the equipment's specs)."],
      cost: "Practical: a studio tentpole's set construction line ran $19M.  LED volume: $3.5k–$15k+ a day, or $35k–$50k a week for a standing stage." },
    { key: "night", title: "Night exterior", seconds: 120, takes: { lo: 10, c: 30, hi: 100 },
      practical: { lo: 680, c: 900, hi: 1120 }, practicalLabel: "Diesel-powered night", practicalShort: "Diesel", practicalNoun: "a diesel-powered night",
      vfx: { lo: 70, c: 120, hi: 170 }, vfxLabel: "Same night on grid power", vfxShort: "Grid power", vfxNoun: "the same night on grid power",
      body: ["Big night exteriors run 18K lamps on condors from tow-plant generators, which are usually oversized, since 83% of the production generators that were measured never ran above half their capacity.",
             "Swapping diesel for a grid tie-in or batteries already gets rid of 60–90% of the lighting footprint."],
      cost: "Mostly crew time at night rates.  A studio tentpole's lighting line ran $7.1M." },
    { key: "rain", title: "Rain scene", seconds: 60, takes: { lo: 5, c: 10, hi: 30 },
      practical: { lo: 118, c: 300, hi: 590 }, practicalLabel: "Practical rain, 4 hours", practicalShort: "Practical rain", practicalNoun: "4 hours of practical rain",
      vfx: { lo: 1, c: 3, hi: 6 }, vfxLabel: "Library rain elements", vfxShort: "Library rain", vfxNoun: "compositing library rain",
      body: ["Practical rain is modest on carbon but heavy on water, since a rain rig for a car scene runs 500–800 liters a minute.  So 4 hours of rain uses about 120,000–190,000 liters.",
             "Real rain on actors still looks best, which pushes productions to use a mix of both."],
      cost: "Practical: part of the effects budget.  Composited rain: $2k–$20k per shot." },
    { key: "impossible", title: "Creature or disaster shot", seconds: 5, takes: { lo: 15, c: 50, hi: 150 },
      practical: null, practicalLabel: "",
      vfx: { lo: 700, c: 1750, hi: 3150 }, vfxLabel: "Hero CG shot (2–9 MWh)", vfxShort: "CG", vfxNoun: "a hero CG shot",
      body: ["When shooting practically isn't possible, you're comparing AI against VFX, and heavy VFX uses a lot of energy.  Weta's single longest shot on <i>Avatar: The Way of Water</i> took 13.6 million hours of processor time.  Where the render farm sits matters as much, because running that same shot on New Zealand's mostly renewable grid emits about a quarter of what it would on the US grid.",
             "Netflix's <i>El Eternauta</i> finished its AI building collapse about 10× faster than traditional VFX.  However, hero creature performance is still hard to control with AI."],
      cost: "CG creature: $15k–$50k per shot, and $200k–$600k per scene for a hero creature.  Digi-doubles start around $300k per shot." },
    { key: "dialogue", title: "Two people talking", seconds: 120, takes: { lo: 10, c: 30, hi: 300 },
      practical: { lo: 29, c: 105, hi: 140 }, practicalLabel: "On a standing set", practicalShort: "Standing set", practicalNoun: "shooting on a standing set",
      vfx: { lo: 600, c: 860, hi: 1300 }, vfxLabel: "A whole location day", vfxShort: "Location day", vfxNoun: "a whole location day",
      body: ["This is where AI's advantage disappears, since on a set that already exists, shooting the scene only adds a few hours of lighting.",
             "Performance and lip-sync take more generated takes to get right, and doing enough of them puts AI above the practical footprint."],
      cost: "Practical: little extra cost on a set that already exists.  AI still needs heavy human work on performance and lip-sync." },
  ],


  /* ---------- Access: what happens when anyone can generate ----------
     Rungs are annual kg CO2e.  The scenario uses Seedance 2.5 at 720p. */
  access: {
    model: "seedance25", res: "720p",
    // kg is a single figure, or {lo, c, hi} for an estimate with a range.  once marks a single production, not a year.
    rungs: [
      { key: "ukPerson", label: "One UK resident's year", kg: 4400, cls: "alt", src: "UK territorial emissions per person" },
      { key: "usPerson", label: "One American's year", kg: 14300, cls: "alt", src: "US territorial emissions per person" },
      { key: "indie", label: "One indie feature", kg: 150000, once: true, src: "General estimate for a typical indie feature" },
      { key: "indieFr", label: "French indie feature, average", kg: 271000, once: true, src: "Ecoprod Carbon'Clap 2024, from films with an average budget of €7.0M" },
      { key: "tentpole", label: "One studio tentpole", kg: 3177200, once: true, src: "Sustainable Entertainment Alliance 2023–24, raised 1.3× to full footprint" },
      { key: "ukScreen", label: "UK TV production, 2024", kg: 174437000, src: "BAFTA albert ACCELERATE 2025: 2,540 footprints, most UK TV and few UK features" },
      { key: "netflix", label: "Netflix's production footprint, 2025", kg: 433000000, src: "Netflix 2025 ESG report: 37% of 1,170,824 metric tons on a target basis, rounded." },
      { key: "worldScreen", label: "All film and TV production worldwide", kg: { lo: 2.0e9, c: 3.5e9, hi: 6.5e9 }, src: "Our estimate from UK, US, French, and Netflix data, 2024.  Production only: no VFX rendering, distribution, or streaming" },
      // Other parts of the economy, for scale (gray).  Cars, flights, and cement count CO2 only.
      { key: "cars", label: "Cars and motorcycles, worldwide", kg: { lo: 3.3e12, c: 3.4e12, hi: 3.5e12 }, cls: "ref", src: "IEA World Energy Outlook 2025 for cars in 2024, plus an estimate for motorcycles.  Tailpipe CO2 only, not fuel production" },
      { key: "flights", label: "Commercial flights, worldwide", kg: { lo: 0.88e12, c: 0.94e12, hi: 1.02e12 }, cls: "ref", src: "IATA and IEA, 2024.  CO2 only: contrails and other high-altitude effects add roughly 70% more warming" },
      { key: "livestock", label: "Livestock digestion, worldwide", kg: { lo: 2.84e12, c: 2.95e12, hi: 3.3e12 }, cls: "ref", src: "FAOSTAT, 2023.  Methane that cattle and other livestock burp, as CO2e" },
      { key: "cement", label: "Cement, worldwide", kg: { lo: 2.3e12, c: 2.3e12, hi: 2.6e12 }, cls: "ref", src: "IEA World Energy Outlook 2025, 2024.  CO2 from making cement and the fuel that fires its kilns" },
      { key: "fashion", label: "Fashion and textiles, worldwide", kg: { lo: 0.94e12, c: 2.1e12, hi: 4.0e12 }, cls: "ref", src: "McKinsey and Global Fashion Agenda, 2018 data.  Other studies range from 0.94 to 4 billion metric tons" },
    ],
    // Disclosed volume, early 2026: 300–550 million generated seconds a day across platforms that
    // publish counts.  lo: 300 M s/day at 2 Wh/s; c: about 1.5 TWh a year; hi: 550 M s/day at Seedance 720p.
    world: { label: "Early 2026 AI-video scenario", kg: { lo: 0.09e9, c: 0.6e9, hi: 4.4e9 } },
    prose: [
      "The calculator compares two ways of making one production.  Access changes the bigger picture.  People can generate clips without a shoot, and there is no reliable global count of how many of those clips are posted or watched.",
      "One person generating a minute of Seedance 2.5 a day for a year comes to about 590 kg of CO2e in our Johor scenario.  At that pace, about 250 people match a typical indie feature, about 5,400 match a studio tentpole, and about 6 million match our annual estimate for world film and TV production.",
      "An early-2026 scenario for a group of platforms came to 300–550 million generated seconds a day using reports from different periods.  SpaceX later reported that Grok Imagine alone averaged more than 2 billion videos per month as of March 31.  A November study counted variants differently and estimated about 7.2 billion single-output videos in 2026, or about 130 million generated seconds a day at its average clip length.",
      "Our estimate for all film and TV production is roughly 2–6.5 million metric tons of CO2e a year, with 3.5 million at the center.  The November study estimated about 124,000 metric tons for AI video generation in 2026, with a range of about 24,000–409,000 metric tons.  That study includes training and storage, and its reference model leaves out audio and playback.  Its midpoint is about 4% of our film and TV estimate.",
      "On the central estimates, AI video is still smaller than film and TV production.  The comparison depends on how many clips people generate, how much computing each clip takes, and how much of that work would otherwise have been shot.",
      "MiniMax reported that monthly video generations rose about 653% from June to November 2025, when it launched newer, faster tiers.  The November 2026 study found that efficiency and generation volume both matter when estimating future emissions.",
      "TikTok said it had labeled more than 3 billion videos as AI-generated or significantly AI-edited by October 2026.  A November study classified about 8% of the posts sampled from Revid's TikTok index as AI-generated.  The two numbers count different populations.  Neither tells us what share of all generated clips gets posted or watched.",
      "Views change how the same footprint is spread across an audience.  A 130-minute tentpole with a footprint of about 3,200 metric tons and 100 million complete views comes to about 15 grams per hour watched.  A ten-second AI clip generated five times and watched all the way through by 20 people comes to about 24 kg per hour watched in our Seedance 2.5 scenario.  Both examples use illustrative audiences.",
    ],
    facts: [
      { fig: "2 billion+", text: "videos produced per month on average by Grok Imagine as of March 31, 2026, according to SpaceX's IPO roadshow." },
      { fig: "About 35,000 hours", text: "of generated video per day in one November study's model of 2026, using that study's average clip length." },
      { fig: "59% and 21%", text: "of the first 500 recommendations for a new account were AI-generated in two separate Kapwing tests, on TikTok and YouTube Shorts, respectively." },
    ],
  },

  /* ---------- Local or cloud: energy per generated second ----------
     Cloud rows are facility-level estimates from the models above.  Local rows are whole-machine
     energy at the wall unless marked chip-only.  The small Wan rows are scaled to the 30 steps of
     our Mac mini run: Wan's own RTX 4090 time and ML.ENERGY's H100 energy are for 50 steps. */
  localCompare: {
    cloud: [
      { model: "seedance25", res: "720p", label: "Seedance 2.5 · cloud", tip: "Seedance 2.5 at 720p, using the Johor, Malaysia grid and data-center scenario." },
      { model: "minimaxH3", res: "768p", label: "MiniMax H3 · cloud", tip: "MiniMax H3 at 768p, using the Mainland China grid and data-center scenario." },
      { model: "minimaxH3Max", res: "768p", label: "MiniMax H3 Max · cloud", tip: "MiniMax H3 Max at 768p on fal, using a US hyperscale grid and data-center scenario." },
      { gpuWh: { lo: 2.13, c: 2.17, hi: 2.25 }, region: "us", label: "Small Wan model · data center", tip: "The small Wan 2.1 model at 832×480 on one data-center H100 chip, from ML.ENERGY's measurement, adjusted to match our Mac mini test settings and including servers and cooling" },
    ],
    local: [
      { label: "Mid-size Wan model, 720p · gaming PC", wh: { lo: 13.1, c: 14.3, hi: 15.3 }, tip: "Wan 2.2's mid-size model at 1280×704 on a gaming PC with an RTX 4090: Wan's own timing of 535 s, at 420–520 W for the whole computer" },
      { label: "Small Wan model · Mac mini", wh: { lo: 9.98, c: 9.98, hi: 9.98 }, tip: "The small Wan 2.1 model at 832×480 on a base M4 Mac mini: we measured 50.5 Wh for the processor alone over 3 h 25 min.  The whole computer uses more." },
      { label: "Small Wan model · gaming PC", wh: { lo: 3.6, c: 4.2, hi: 4.6 }, tip: "The small Wan 2.1 model at 832×480 on a gaming PC with an RTX 4090: Wan's own timing, adjusted to match our Mac mini test settings, at 420–520 W for the whole computer.  About 21 Wh a clip." },
      { label: "LTX-2.3 · MacBook Pro (M4 Max)", wh: { lo: 1.2, c: 1.8, hi: 2.9 }, tip: "LTX-2.3, a stripped-down open model, at 1280×768 on a MacBook Pro with an M4 Max: 6–15 Wh a clip, estimated from timings measured on other Apple chips" },
      { label: "LTX-Video · Mac mini", wh: { lo: 0.113, c: 0.113, hi: 0.113 }, tip: "LTX-Video, a small, stripped-down open model, at 768×512 on a base M4 Mac mini: we measured 0.57 Wh for the processor alone over 2.3 min" },
    ],
  },

  /* ---------- Factor table for the method section ---------- */
  factorTable: [
    ["Seedance 2.5 chip energy, 720p", "18 Wh/s", "5–40", "OpenRouter generation times, Jegham et al. 2026, and ByteDance's gross margin"],
    ["Seedance 2.5 resolution scaling", "480p 0.57×, 1080p 1.76×", "0.35–2.87×", "Pixels to the 0.7 power, bracketed by measured video models"],
    ["MiniMax H3 chip energy, 768p", "7 Wh/s", "2–20", "MiniMax's H3 speed test, adjusted for the shortcuts it uses in its own service"],
    ["Rest of the server and idle machines", "1.43×", "1.15–2.1×", "Google's August 2025 serving study"],
    ["Data-center cooling and power overhead (PUE), Johor and China", "1.3", "1.15–1.5", "Operator reports and regional surveys"],
    ["Power grid, Johor (Peninsular Malaysia)", "740 g/kWh", "602–800", "Malaysia Energy Commission, provisional 2024; modeled sensitivity"],
    ["Power grid, China (MiniMax)", "530 g/kWh", "404–650", "China MEE 2023 national factor"],
    ["Cooling water at the data center, Johor", "0.5 L per kWh of computing", "0.12–1.9", "EcoLogits, Li et al., AWS, and Microsoft"],
    ["Water used to make the electricity, Johor", "1.7 L/kWh", "1.2–3.9", "EcoLogits and WRI"],
    ["Hardware manufacturing", "0.03 kg per chip-hour", "0.006–0.055", "NVIDIA HGX carbon reports and Boavizta"],
    ["Share of model training", "+5%", "1–30%", "Seaweed-7B's 665,000 chip-hours of training, spread over its use"],
    ["Seedance 2.5 price, 720p", "$0.231/s", "$0.13–$0.47", "BytePlus list, subscriptions, and resellers"],
    ["MiniMax H3 price, 768p", "$0.08/s", "$0.047–$0.10", "MiniMax list, subscriptions, and Runway"],
    ["US studio benchmark to full footprint", "1.3×", "1.15–1.5×", "Our assumption from albert and AdGreen category shares"],
    ["Diesel", "3.29 kg/L", "", "UK DESNZ 2026, mineral diesel including fuel production"],
    ["Long-haul flight, economy", "0.142 kg per passenger-km", "", "UK DESNZ 2026, including high-altitude warming and fuel production"],
    ["Long-haul flight, business", "0.411 kg per passenger-km", "", "UK DESNZ 2026, including high-altitude warming and fuel production"],
    ["Hotel night, US", "16.1 kg", "6.7–51.4 across the six countries shown", "UK DESNZ 2026"],
    ["Meal", "2.7 kg mixed", "0.8 vegetarian, 9.9 beef", "WRAP and DEFRA"],
    ["Production water", "94 L per person per day", "", "One published production case, <i>Raised by Wolves</i> season 2"],
    ["VFX shot rendering", "1,500 kWh typical", "150–5,000", "Weta, DreamWorks, and render-farm disclosures"],
    ["All film and TV production worldwide", "3.5 million t CO2e a year", "2.0–6.5 million", "Our estimate from albert, the Sustainable Entertainment Alliance, Carbon'Clap, Netflix, BFI, Ampere, and WIPO data"],
    ["AI artist day rate", "$450", "$250–$1,000", "Freelance rate surveys, 2026"],
    ["PixVerse V7 chip energy, 720p", "5 Wh/s", "1–19", "Estimate from PixVerse timing, published GPU benchmarks, and price sensitivity"],
    ["HappyWan chip energy, 720p", "10 Wh/s", "3–35", "Estimate from reseller timing, published GPU benchmarks, and price sensitivity"],
    ["Seedance 2.5 4K resolution scaling", "4.66×", "1.8–17.4×", "Estimated from pixel scaling and uncertainty in the serving pipeline"],
  ],

  /* ---------- Sources ---------- */
  sources: [
    { t: "Jegham, Gamazaychikov, and Luccioni, \"Lights, Camera, Carbon\" (arXiv 2607.04553, 2026)", u: "https://arxiv.org/abs/2607.04553" },
    { t: "Google, \"Measuring the environmental impact of delivering AI at Google scale\" (arXiv 2508.15734, 2025)", u: "https://arxiv.org/abs/2508.15734" },
    { t: "OpenRouter, Seedance 2.5 model page and latency data", u: "https://openrouter.ai/bytedance/seedance-2.5" },
    { t: "ML.ENERGY leaderboard, text-to-video tasks", u: "https://ml.energy/leaderboard/data/tasks/text-to-video.json" },
    { t: "MiniMax H3 open-weight release and benchmark", u: "https://github.com/MiniMax-AI/MiniMax-H3" },
    { t: "BytePlus, Seedance 2.5 pricing and Draft Mode", u: "https://ai.byteplus.com/resources/seedance-2-5-api-pricing-draft-mode-and-2-5-flash-how-to-cut-ai-video-iteration-costs-by-up-to-77" },
    { t: "EcoLogits video generation methodology", u: "https://ecologits.ai/latest/methodology/video_generation/" },
    { t: "Li et al., \"Making AI Less Thirsty\" (arXiv 2304.03271)", u: "https://arxiv.org/abs/2304.03271" },
    { t: "Ember, Global Electricity Review 2026", u: "https://ember-energy.org/app/uploads/2026/04/Global-Electricity-Review-2026.pdf" },
    { t: "BAFTA albert, ACCELERATE 2025 report", u: "https://baftaalbert.org/wp-content/uploads/2026/04/ACCELERATE-2025-BAFTA-albert-report.pdf" },
    { t: "Sustainable Entertainment Alliance research", u: "https://www.sustainableentertainmentalliance.org/" },
    { t: "AdGreen 2025 update review", u: "https://cdn.prod.website-files.com/66797978774108bfe3dddcde/686bda7bf91f06a9fbc55ebc_AdGreen%202025%20Update%20Review%20lo-res.pdf" },
    { t: "AdGreen methodology", u: "https://www.weareadgreen.org/methodology" },
    { t: "Ecoprod, Carbon'Clap and Ecoprod label report 2024", u: "https://ecoprod.com/wp-content/uploads/2025/04/english_RAPPORT-CARBONCLAP-ET-LABEL-ECOPROD-2024.pdf" },
    { t: "UK DESNZ greenhouse gas conversion factors, 2026", u: "https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026" },
    { t: "Netflix 2024 Environmental, Social, and Governance report", u: "https://s22.q4cdn.com/959853165/files/doc_downloads/2025/6/2024-Netflix-Environmental-Social-Governance-Report.pdf" },
    { t: "Sony Pictures, virtual production greenhouse gas analysis", u: "https://sonypicturesgreenerworld.com/sites/sonypicturesgreenerworld.com/files/2022-09/Sony%20Pictures_Virtual%20Production%20GHG%20Analysis_2022_2.pdf" },
    { t: "Hell Grind production coverage, CineD", u: "https://www.cined.com/hell-grind-the-95-minute-ai-feature-cannes-2026-says-it-never-screened/" },
    { t: "Coca-Cola's 2025 AI holiday ad, VP Land", u: "https://www.vp-land.com/stories/coca-cola-s-ai-holiday-ad-how-70-000-generated-clips-built-a-familiar-yet-new-commercial" },
    { t: "House of David season 2 AI shots, VP Land", u: "https://www.vp-land.com/stories/house-of-david-season-2-used-253-ai-generated-shots-here-s-how-they-did-it" },
    { t: "Svedka's AI Super Bowl ad, The Hollywood Reporter", u: "https://www.hollywoodreporter.com/business/digital/svedka-super-bowl-ad-ai-watch-1236493612/" },
    { t: "Airbus H125 operating costs, Aviacost", u: "https://aviacost.com/aircraft-operating-cost-calculator/airbus-h125" },
    { t: "xAI, Grok Imagine 1.0 launch post (February 2026)", u: "https://x.com/grok/status/2018165333643997600" },
    { t: "Google, Veo and Flow usage updates", u: "https://blog.google/innovation-and-ai/products/veo-updates-flow/" },
    { t: "MiniMax full-year 2025 results", u: "https://www.minimax.io/news/minimax-global-announces-full-year-2025-financial-results" },
    { t: "Kapwing, AI slop report", u: "https://www.kapwing.com/blog/ai-slop-report-the-global-rise-of-low-quality-ai-videos/" },
    { t: "IEA, Key Questions on Energy and AI (2026)", u: "https://iea.blob.core.windows.net/assets/3179f7f8-01f6-4dd6-bffa-c9f7b73f1dc9/KeyQuestionsonEnergyandAI.pdf" },
    { t: "Stephen Follows, feature films without a sales agent", u: "https://stephenfollows.com/p/how-many-feature-films-never-sign-with-a-sales-agent" },
    { t: "Sustainable Entertainment Alliance, Carbon Emissions of Film and Television Production 2023–2024", u: "https://cdn.sanity.io/files/pkrr84s9/production/911be83931fb506a487855de55145557aa363603.pdf" },
    { t: "WIPO, global film production count for 2024", u: "https://www.wipo.int/en/web/global-innovation-index/w/blogs/2026/lights-camera-records-global-film-production" },
    { t: "Ampere Analysis, global content spend", u: "https://www.ampereanalysis.com/insight/global-content-investment-to-hit-255bn-in-2026-as-streamers-cement-market-leadership" },
    { t: "Our estimate of global film and TV production emissions", u: "https://github.com/adachis/green-film-comparison-tool/blob/main/research/streams/K_global_production_footprint.md" },
    { t: "Wan 2.1 computational-efficiency tables", u: "https://github.com/Wan-Video/Wan2.1" },
    { t: "Artificial Analysis, text-to-video arena leaderboard", u: "https://artificialanalysis.ai/video/leaderboard/text-to-video" },
    { t: "The Spinoff, how Wētā rendered Avatar: The Way of Water in the cloud (2022)", u: "https://thespinoff.co.nz/business/08-12-2022/like-seeing-the-first-images-from-the-moon-how-weta-gave-avatar-2-its-visual-wow-factor" },
    { t: "AWS, Avatar: The Way of Water and the future of filmmaking (2023)", u: "https://aws.amazon.com/blogs/media/avatar-the-way-of-water-and-the-future-of-filmmaking/" },
    { t: "New Zealand MBIE, Energy in New Zealand 2023", u: "https://www.mbie.govt.nz/about/news/energy-in-new-zealand-2023-shows-renewable-electricity-generation-increased-to-87-percent" },
    { t: "Amazon 2022 Sustainability Report", u: "https://sustainability.aboutamazon.com/2022-sustainability-executive-summary.pdf" },
    { t: "The Christian Science Monitor, Lightstorm's solar array for the Avatar sequels (2012)", u: "https://www.csmonitor.com/Environment/Energy-Voices/2012/1010/James-Cameron-s-Avatar-films-run-on-clean-energy" },
    { t: "The Academy, how Avatar: The Way of Water ran a greener set (2022)", u: "https://newsletter.oscars.org/news/post/avatar-the-way-of-wayer-suzy-amis-cameron-interview" },
    { t: "IEA, World Energy Outlook 2025 (cars, aviation, and cement emissions)", u: "https://iea.blob.core.windows.net/assets/9753df19-0a71-422a-b725-012c555763b3/WorldEnergyOutlook2025.pdf" },
    { t: "IATA, aviation emissions in 2024", u: "https://www.iata.org/en/iata-repository/publications/economic-reports/2024-aviation-emissions-efficiency-gains-vs.-rising-totals" },
    { t: "FAOSTAT, emissions totals (enteric fermentation)", u: "https://www.fao.org/faostat/en/#data/GT" },
    { t: "McKinsey and Global Fashion Agenda, Fashion on Climate (2020)", u: "https://globalfashionagenda.org/wp-content/uploads/2022/09/Fashion-on-Climate-Report-2020.pdf" },
    { t: "US Energy Information Administration, how much electricity an American home uses", u: "https://www.eia.gov/tools/faqs/faq.php?id=97&t=3" },
    { t: "Our energy measurements of five open models on a base M4 Mac mini", u: "https://github.com/adachis/green-film-comparison-tool/blob/main/research/streams/J_mac_mini_measurements.md" },
    { t: "Full research streams, calculations, and timing data", u: "https://github.com/adachis/green-film-comparison-tool/tree/main/research" },
    { t: "Alibaba Cloud, From Brief to Final Cut: HappyWan Is Now Available", u: "https://www.alibabacloud.com/blog/from-brief-to-final-cut-happywan-is-now-available_603885" },
    { t: "PixVerse Unveils V7", u: "https://pixverse.ai/en/blog/pixverse-unveils-v7" },
    { t: "Measured from the feed, Coignion et al.", u: "https://arxiv.org/html/2611.17938v1" },
    { t: "Netflix 2025 Environmental, Social & Governance Report", u: "https://downloads.ctfassets.net/4cd45et68cgf/4wE55CdOTayavbYsdmB16O/40151d21709e52b10b0905bcdb8ac736/2025_Netflix_Environmental_Social_Governance__ESG__Report_Final.pdf" },
    { t: "Energy Commission of Malaysia, Provisional Grid Emission Factor 2022–2024", u: "https://myenergystats.st.gov.my/documents/d/guest/grid-emission-factor-gef-in-malaysia-2022-2024-provisional-" },
    { t: "SEA, Greenhouse Gas Emissions in Sports Broadcasts", u: "https://cdn.sanity.io/files/pkrr84s9/production/524d2eb4989952604b15f86b7ff0856d177fd2d7.pdf" },
    { t: "Wan 2.2 computational efficiency", u: "https://github.com/Wan-Video/Wan2.2" },
    { t: "Kapwing TikTok AI Slop Report", u: "https://www.kapwing.com/resources/the-tiktok-ai-slop-report/" },
    { t: "DESNZ 2026 revised flat-format greenhouse gas factors", u: "https://assets.publishing.service.gov.uk/media/6a6c9748862aaf18d9c62ac9/ghg-conversion-factors-2026-flat-format-revised.xlsx" },
  ],

  /* ---------- Cost context ---------- */
  laborDayRate: { lo: 250, c: 450, hi: 1000 },    // AI artist day rate, USD

  /* ---------- Everyday equivalents ---------- */
  equiv: {
    carKmKg: 0.16591,       // average car, kg CO2e per km
    phoneChargeWh: 15,      // one full smartphone charge, approximately
    showerL: 65,            // an 8-minute shower
    ukPersonYearT: 4.4,     // UK territorial CO2e per person per year
    usPersonYearT: 14.3,
    usHomeKwhYear: 10491,   // average US residential utility customer, 2025 (EIA); used for the rendering comparisons in the Method copy
  },
};
if (typeof module !== "undefined") module.exports = DATA;
