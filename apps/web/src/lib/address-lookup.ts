export interface VerifiedArkansasAddress {
  id: string;
  street: string;
  city: string;
  state: "AR";
  zip: string;
  county: string;
  lat: number;
  lng: number;
  formatted: string;
  multiUnitHint?: boolean;
}

export const ARKANSAS_ADDRESS_CATALOG: VerifiedArkansasAddress[] = [
  {
    id: "ar-lr-1",
    street: "412 W Markham St",
    city: "Little Rock",
    state: "AR",
    zip: "72201",
    county: "Pulaski County",
    lat: 34.7484,
    lng: -92.2756,
    formatted: "412 W Markham St, Little Rock, AR 72201",
    multiUnitHint: true,
  },
  {
    id: "ar-lr-2",
    street: "1405 Kavanaugh Blvd",
    city: "Little Rock",
    state: "AR",
    zip: "72205",
    county: "Pulaski County",
    lat: 34.7568,
    lng: -92.3231,
    formatted: "1405 Kavanaugh Blvd, Little Rock, AR 72205",
  },
  {
    id: "ar-lr-3",
    street: "2810 Cantrell Rd",
    city: "Little Rock",
    state: "AR",
    zip: "72202",
    county: "Pulaski County",
    lat: 34.7532,
    lng: -92.2994,
    formatted: "2810 Cantrell Rd, Little Rock, AR 72202",
    multiUnitHint: true,
  },
  {
    id: "ar-lr-4",
    street: "17200 Chenal Pkwy",
    city: "Little Rock",
    state: "AR",
    zip: "72223",
    county: "Pulaski County",
    lat: 34.7731,
    lng: -92.4562,
    formatted: "17200 Chenal Pkwy, Little Rock, AR 72223",
    multiUnitHint: true,
  },
  {
    id: "ar-nlr-1",
    street: "310 Main St",
    city: "North Little Rock",
    state: "AR",
    zip: "72114",
    county: "Pulaski County",
    lat: 34.7562,
    lng: -92.2671,
    formatted: "310 Main St, North Little Rock, AR 72114",
    multiUnitHint: true,
  },
  {
    id: "ar-bentonville-1",
    street: "810 SW A St",
    city: "Bentonville",
    state: "AR",
    zip: "72712",
    county: "Benton County",
    lat: 36.3645,
    lng: -94.2102,
    formatted: "810 SW A St, Bentonville, AR 72712",
    multiUnitHint: true,
  },
  {
    id: "ar-bentonville-2",
    street: "2204 NE J St",
    city: "Bentonville",
    state: "AR",
    zip: "72712",
    county: "Benton County",
    lat: 36.3924,
    lng: -94.1972,
    formatted: "2204 NE J St, Bentonville, AR 72712",
  },
  {
    id: "ar-fayetteville-1",
    street: "518 W Dickson St",
    city: "Fayetteville",
    state: "AR",
    zip: "72701",
    county: "Washington County",
    lat: 36.0665,
    lng: -94.1669,
    formatted: "518 W Dickson St, Fayetteville, AR 72701",
    multiUnitHint: true,
  },
  {
    id: "ar-fayetteville-2",
    street: "2415 N College Ave",
    city: "Fayetteville",
    state: "AR",
    zip: "72703",
    county: "Washington County",
    lat: 36.0942,
    lng: -94.1563,
    formatted: "2415 N College Ave, Fayetteville, AR 72703",
    multiUnitHint: true,
  },
  {
    id: "ar-conway-1",
    street: "1120 Oak St",
    city: "Conway",
    state: "AR",
    zip: "72032",
    county: "Faulkner County",
    lat: 35.0908,
    lng: -92.4421,
    formatted: "1120 Oak St, Conway, AR 72032",
  },
  {
    id: "ar-conway-2",
    street: "2150 Dave Ward Dr",
    city: "Conway",
    state: "AR",
    zip: "72034",
    county: "Faulkner County",
    lat: 35.0706,
    lng: -92.4664,
    formatted: "2150 Dave Ward Dr, Conway, AR 72034",
    multiUnitHint: true,
  },
  {
    id: "ar-rogers-1",
    street: "410 S 2nd St",
    city: "Rogers",
    state: "AR",
    zip: "72756",
    county: "Benton County",
    lat: 36.3291,
    lng: -94.1185,
    formatted: "410 S 2nd St, Rogers, AR 72756",
  },
  {
    id: "ar-rogers-2",
    street: "3900 S Pinnacle Hills Pkwy",
    city: "Rogers",
    state: "AR",
    zip: "72758",
    county: "Benton County",
    lat: 36.3029,
    lng: -94.1795,
    formatted: "3900 S Pinnacle Hills Pkwy, Rogers, AR 72758",
    multiUnitHint: true,
  },
  {
    id: "ar-springdale-1",
    street: "104 E Emma Ave",
    city: "Springdale",
    state: "AR",
    zip: "72764",
    county: "Washington County",
    lat: 36.1867,
    lng: -94.1288,
    formatted: "104 E Emma Ave, Springdale, AR 72764",
  },
  {
    id: "ar-jonesboro-1",
    street: "312 S Main St",
    city: "Jonesboro",
    state: "AR",
    zip: "72401",
    county: "Craighead County",
    lat: 35.8403,
    lng: -90.7043,
    formatted: "312 S Main St, Jonesboro, AR 72401",
    multiUnitHint: true,
  },
  {
    id: "ar-fortsmith-1",
    street: "901 Garrison Ave",
    city: "Fort Smith",
    state: "AR",
    zip: "72901",
    county: "Sebastian County",
    lat: 35.3859,
    lng: -94.4215,
    formatted: "901 Garrison Ave, Fort Smith, AR 72901",
    multiUnitHint: true,
  },
  {
    id: "ar-hotsprings-1",
    street: "620 Central Ave",
    city: "Hot Springs",
    state: "AR",
    zip: "71901",
    county: "Garland County",
    lat: 34.5131,
    lng: -93.0552,
    formatted: "620 Central Ave, Hot Springs, AR 71901",
  },
  {
    id: "ar-cabot-1",
    street: "408 W Main St",
    city: "Cabot",
    state: "AR",
    zip: "72023",
    county: "Lonoke County",
    lat: 34.9745,
    lng: -92.0211,
    formatted: "408 W Main St, Cabot, AR 72023",
  },
  {
    id: "ar-bryant-1",
    street: "210 SW 3rd St",
    city: "Bryant",
    state: "AR",
    zip: "72022",
    county: "Saline County",
    lat: 34.5959,
    lng: -92.4893,
    formatted: "210 SW 3rd St, Bryant, AR 72022",
  },
  {
    id: "ar-searcy-1",
    street: "915 E Market Ave",
    city: "Searcy",
    state: "AR",
    zip: "72143",
    county: "White County",
    lat: 35.2506,
    lng: -91.7363,
    formatted: "915 E Market Ave, Searcy, AR 72143",
  },
];

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  "little rock": { lat: 34.7465, lng: -92.2896 },
  "north little rock": { lat: 34.7695, lng: -92.2671 },
  conway: { lat: 35.0887, lng: -92.4421 },
  bentonville: { lat: 36.3729, lng: -94.2088 },
  fayetteville: { lat: 36.0626, lng: -94.1574 },
  rogers: { lat: 36.332, lng: -94.1185 },
  springdale: { lat: 36.1867, lng: -94.1288 },
  jonesboro: { lat: 35.8423, lng: -90.7043 },
  "fort smith": { lat: 35.3859, lng: -94.3985 },
  "hot springs": { lat: 34.5037, lng: -93.0552 },
  cabot: { lat: 34.9745, lng: -92.0165 },
  bryant: { lat: 34.5959, lng: -92.4893 },
  benton: { lat: 34.5645, lng: -92.5868 },
  searcy: { lat: 35.2506, lng: -91.7363 },
  russellville: { lat: 35.2784, lng: -93.1338 },
  texarkana: { lat: 33.4418, lng: -94.0377 },
};

export const searchArkansasAddresses = (
  query: string
): VerifiedArkansasAddress[] => {
  const q = query.trim().toLowerCase();
  if (!q) {
    return ARKANSAS_ADDRESS_CATALOG.slice(0, 5);
  }

  const tokens = q.split(/\s+/u).filter(Boolean);
  const matches = ARKANSAS_ADDRESS_CATALOG.filter((item) => {
    const haystack =
      `${item.street} ${item.city} ${item.zip} ${item.county}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
  return matches.slice(0, 6);
};

const toRad = (deg: number) => (deg * Math.PI) / 180;
export const estimateMilesBetweenArkansasCities = (
  cityA: string,
  cityB: string
): number | null => {
  const a = CITY_COORDS[cityA.trim().toLowerCase()];
  const b = CITY_COORDS[cityB.trim().toLowerCase()];
  if (!a || !b) {
    return null;
  }

  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const miles = 2 * 3958.8 * Math.asin(Math.sqrt(h));
  return Math.round(miles);
};

export const formatFullAddressLine = (parts: {
  street: string;
  unit?: string;
  city: string;
  zip: string;
}): string => {
  const unitClean = parts.unit?.trim();
  const streetPart = unitClean
    ? `${parts.street.trim()}, ${unitClean}`
    : parts.street.trim();
  return `${streetPart}, ${parts.city.trim()}${parts.city.includes(",") ? "" : ", AR"} ${parts.zip.trim()}`;
};
