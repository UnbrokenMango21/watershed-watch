/**
 * Dissolved oxygen in fresh water at equilibrium with water-saturated air.
 *
 * Benson and Krause (1980, 1984), in the form the US Geological Survey adopted in Office of Water Quality
 * Technical Memorandum 2011.03: equation 7 (concentration at 1 atmosphere) and equations 9 to 11 (pressure).
 * Salinity is taken as zero. Valid from 0 to 40 °C and 0.5 to 1.1 atmospheres.
 * https://water.usgs.gov/water-resources/memos/documents/WQ.2011.03.pdf
 */
export const OXYGEN_SOURCE_URL = "https://water.usgs.gov/water-resources/memos/documents/WQ.2011.03.pdf";

/** Saturated dissolved oxygen in mg/L at a water temperature in °C and a barometric pressure in atmospheres. */
export function oxygenSaturation(celsius: number, atmospheres = 1): number {
  const t = celsius + 273.15;
  const atOne = Math.exp(-139.34411 + 1.575701e5 / t - 6.642308e7 / t ** 2 + 1.2438e10 / t ** 3 - 8.621949e11 / t ** 4);
  if (atmospheres === 1) return atOne;
  const vapor = Math.exp(11.8571 - 3840.7 / t - 216961 / t ** 2);
  const theta = 0.000975 - 1.426e-5 * celsius + 6.436e-8 * celsius ** 2;
  return atOne * ((atmospheres - vapor) * (1 - theta * atmospheres)) / ((1 - vapor) * (1 - theta));
}

/** Pressure of the ICAO standard atmosphere, in atmospheres, at an elevation in meters. */
export const standardPressure = (meters: number) => (1 - 2.25577e-5 * meters) ** 5.25588;
