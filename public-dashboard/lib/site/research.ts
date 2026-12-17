/**
 * Research content for /research, taken from the WaQuM Lab's public pages and the Penn State ABE directory
 * (checked 2026-11-28). Keep authorship exactly as the lab lists it. Lab projects and publications are the
 * lab's work, not outputs of Watershed Watch.
 */
export const labLinks = {
  lab: "https://sites.psu.edu/waqumlab/",
  team: "https://sites.psu.edu/waqumlab/the-team/",
  publications: "https://sites.psu.edu/waqumlab/publications/",
  projects: "https://sites.psu.edu/waqumlab/research-projects/",
  pi: "https://abe.psu.edu/directory/fpp5057",
  extension: "https://extension.psu.edu/water/watershed-protection-and-restoration/water-quality-and-management",
} as const;

export const themes = [
  { title: "Stream water quality", body: "How nutrients and sediment move through streams, and how stream processes take up and transform them." },
  { title: "Conservation practices", body: "Field-scale effects of agricultural and urban best management practices on streams, soils and ecosystems." },
  { title: "Watersheds and land use", body: "How land use and a changing climate shape water quality across a watershed, studied with monitoring, modeling and geospatial analysis." },
  { title: "Community engagement", body: "Outreach, citizen science and hands-on education that help communities look after their own watersheds." },
] as const;

export const labProjects = [
  "Monitoring water quality on farms before and after conservation practices are installed, and learning what helps or holds back their adoption.",
  "Tracer studies in streams with riparian buffers, to follow how nutrient uptake changes through the seasons.",
  "Trends in stream water quality data from the Bald Eagle Watershed.",
  "Sheep wool pellets as a soil amendment for healthier soils and streams.",
] as const;

export type Publication = { authors: string; year: number; title: string; venue: string; doi: string };

export const publications: readonly Publication[] = [
  { authors: "Femeena, P. V., Costello, C., and Brennan, R. A.", year: 2023, title: "Spatial optimization of nutrient recovery from dairy farms to support economically viable load reductions in the Chesapeake Bay Watershed", venue: "Agricultural Systems, 207, 103640", doi: "10.1016/j.agsy.2023.103640" },
  { authors: "Doaemo, W., Betasolo, M., Montenegro, J. F., Pizzigoni, S., Kvashuk, A., Femeena, P. V., and Mohan, M.", year: 2023, title: "Evaluating the impacts of environmental and anthropogenic factors on water quality in the Bumbu River Watershed, Papua New Guinea", venue: "Water, 15, 489", doi: "10.3390/w15030489" },
  { authors: "Femeena, P. V., House, G. R., and Brennan, R. A.", year: 2022, title: "Creating a circular nitrogen bioeconomy in agricultural systems through nutrient recovery and upcycling by microalgae and duckweed: past efforts and future trends", venue: "Transactions of the ASABE, 65(2), 327–346", doi: "10.13031/ja.14891" },
  { authors: "Femeena, P. V., Chaubey, I., Aubeneau, A., McMillan, S., Wagner, P. D., and Fohrer, N.", year: 2020, title: "An improved process-based representation of stream solute transport in the soil and water assessment tools", venue: "Hydrological Processes", doi: "10.1002/hyp.13751" },
  { authors: "Femeena, P. V., Chaubey, I., Aubeneau, A., McMillan, S., Wagner, P. D., and Fohrer, N.", year: 2019, title: "Simple regression models can act as calibration-substitute to approximate transient storage parameters in streams", venue: "Advances in Water Resources, 123, 201–209", doi: "10.1016/j.advwatres.2018.11.010" },
  { authors: "Femeena, P. V., Sudheer, K. P., Cibin, R., and Chaubey, I.", year: 2018, title: "Spatial optimization of cropping pattern for sustainable food and biofuel production with minimal downstream pollution", venue: "Journal of Environmental Management, 212, 198–209", doi: "10.1016/j.jenvman.2018.01.060" },
];
