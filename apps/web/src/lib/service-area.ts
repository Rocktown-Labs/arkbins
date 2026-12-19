export interface ArkansasRegion {
  name: string
  cities: string[]
  driveNote: string
}

export const ARKANSAS_REGIONS: ArkansasRegion[] = [
  {
    name: 'Central Arkansas',
    cities: ['Little Rock', 'North Little Rock', 'Conway', 'Cabot', 'Benton', 'Bryant', 'Searcy'],
    driveNote: 'Scheduled 2-hour windows, subject to availability',
  },
  {
    name: 'Northwest Arkansas',
    cities: ['Fayetteville', 'Bentonville', 'Rogers', 'Springdale', 'Siloam Springs'],
    driveNote: 'Statewide Arkansas delivery and pickup',
  },
  {
    name: 'Northeast & Delta',
    cities: ['Jonesboro', 'Paragould', 'Batesville', 'West Memphis', 'Blytheville'],
    driveNote: 'Scheduled 2-hour arrival windows',
  },
  {
    name: 'River Valley, West & South',
    cities: ['Fort Smith', 'Hot Springs', 'Russellville', 'Pine Bluff', 'El Dorado', 'Texarkana'],
    driveNote: 'Statewide coverage across all 75 counties',
  },
]

export const POPULAR_ARKANSAS_CITIES = [
  'Little Rock',
  'Fayetteville',
  'Bentonville',
  'Conway',
  'Rogers',
  'Springdale',
  'Jonesboro',
  'Fort Smith',
  'Hot Springs',
  'Cabot',
  'Benton',
  'Bryant',
  'Searcy',
  'North Little Rock',
  'Russellville',
  'Texarkana',
  'El Dorado',
  'Mountain Home',
  'Batesville',
  'Pine Bluff',
] as const

export interface CityTaxInfo {
  salesTaxRate: number // State (6.5%) + typical county & city destination tax
  shortTermRentalRate: number // 1.00% Ark. Code Ann. § 26-63-301 (< 30 days)
  label: string
}

const KNOWN_CITY_TAX: Record<string, CityTaxInfo> = {
  'little rock': { salesTaxRate: 0.08625, shortTermRentalRate: 0.01, label: 'Little Rock, AR' },
  fayetteville: { salesTaxRate: 0.0975, shortTermRentalRate: 0.01, label: 'Fayetteville, AR' },
  bentonville: { salesTaxRate: 0.095, shortTermRentalRate: 0.01, label: 'Bentonville, AR' },
  rogers: { salesTaxRate: 0.095, shortTermRentalRate: 0.01, label: 'Rogers, AR' },
  conway: { salesTaxRate: 0.09125, shortTermRentalRate: 0.01, label: 'Conway, AR' },
  jonesboro: { salesTaxRate: 0.085, shortTermRentalRate: 0.01, label: 'Jonesboro, AR' },
  'fort smith': { salesTaxRate: 0.0975, shortTermRentalRate: 0.01, label: 'Fort Smith, AR' },
  'hot springs': { salesTaxRate: 0.095, shortTermRentalRate: 0.01, label: 'Hot Springs, AR' },
  cabot: { salesTaxRate: 0.095, shortTermRentalRate: 0.01, label: 'Cabot, AR' },
  searcy: { salesTaxRate: 0.1025, shortTermRentalRate: 0.01, label: 'Searcy, AR' },
}

const DEFAULT_ARKANSAS_TAX: CityTaxInfo = {
  salesTaxRate: 0.095,
  shortTermRentalRate: 0.01,
  label: 'Arkansas (estimated)',
}

export function getCityTaxInfo(city: string): CityTaxInfo {
  const normalized = city.trim().toLowerCase()
  return KNOWN_CITY_TAX[normalized] ?? DEFAULT_ARKANSAS_TAX
}
