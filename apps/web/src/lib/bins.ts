export interface FamilyMember {
  id: string
  name: string
  initials: string
  accent: string
  contact?: string
  inviteChannel?: 'sms' | 'email' | 'local'
  inviteStatus?: 'owner' | 'invited' | 'joined' | 'local'
}

export interface BinPhoto {
  id: string
  caption: string
  dataUrl: string
}

export interface BinInventoryItem {
  id: string
  name: string
  quantity: string
  unpacked?: boolean
}

export type BinStatus = 'empty' | 'packing' | 'packed' | 'unpacked' | 'donation'

export interface BinRecord {
  code: string
  name: string
  room: string
  assigneeId: string
  status: BinStatus
  isDonation: boolean
  photos: BinPhoto[]
  items: BinInventoryItem[]
  updatedLabel: string
}

export const DEFAULT_FAMILY_MEMBERS: FamilyMember[] = [
  { id: 'mom', name: 'Mom', initials: 'M', accent: '#103F36', inviteStatus: 'owner' },
  {
    id: 'dad',
    name: 'Dad',
    initials: 'D',
    accent: '#548674',
    contact: '(501) 555-0192',
    inviteChannel: 'sms',
    inviteStatus: 'joined',
  },
  { id: 'maya', name: 'Maya', initials: 'MY', accent: '#D86234', inviteChannel: 'local', inviteStatus: 'local' },
  { id: 'leo', name: 'Leo', initials: 'L', accent: '#8B6B3E', inviteChannel: 'local', inviteStatus: 'local' },
]

export const ROOM_OPTIONS = [
  'Kitchen',
  'Living Room',
  'Primary Bedroom',
  'Maya’s Room',
  'Leo’s Room',
  'Home Office',
  'Garage',
  'Donations',
] as const

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function makeIllustratedPhoto(
  bg: string,
  accent: string,
  title: string,
  subtitle: string,
): string {
  const safeTitle = escapeXml(title)
  const safeSubtitle = escapeXml(subtitle)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" width="320" height="220">
    <rect width="320" height="220" fill="${bg}"/>
    <rect x="24" y="24" width="272" height="172" rx="14" fill="rgba(255,255,255,0.72)"/>
    <circle cx="88" cy="94" r="28" fill="${accent}" opacity="0.22"/>
    <rect x="70" y="76" width="36" height="36" rx="8" fill="${accent}"/>
    <rect x="132" y="78" width="128" height="13" rx="6.5" fill="#103F36" opacity="0.82"/>
    <rect x="132" y="101" width="90" height="10" rx="5" fill="#103F36" opacity="0.3"/>
    <text x="44" y="158" font-family="sans-serif" font-size="14" font-weight="700" fill="#103F36">${safeTitle}</text>
    <text x="44" y="177" font-family="sans-serif" font-size="11.5" fill="#3D5F56">${safeSubtitle}</text>
  </svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

interface SeedBinBlueprint {
  seq: number
  name: string
  room: (typeof ROOM_OPTIONS)[number]
  assigneeId: string
  status: BinStatus
  updatedLabel: string
  items: Array<[string, string, boolean?]>
  photos?: Array<{ caption: string; bg: string; accent: string; title: string; subtitle: string }>
}

const FIFTY_TOTE_BLUEPRINTS: SeedBinBlueprint[] = [
  // ---- KITCHEN (9 bins) ----
  {
    seq: 1,
    name: 'Everyday Plates & Bowls',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '25m ago',
    items: [
      ['Dinner Plates (Wrapped)', '12 pcs'],
      ['Cereal & Soup Bowls', '10 pcs'],
      ['Serving Platters', '3 pcs'],
    ],
  },
  {
    seq: 2,
    name: 'Drinking Glasses & Tumblers',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '40m ago',
    items: [
      ['Everyday Glassware', '12 pcs'],
      ['Insulated Water Bottles', '6 pcs'],
      ['Wine Glasses (Divided)', '6 pcs'],
    ],
  },
  {
    seq: 3,
    name: 'Pots, Lids & Saucepans',
    room: 'Kitchen',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: '1h ago',
    items: [
      ['Stainless Stockpot + Lid', '1 set'],
      ['2-Qt & 4-Qt Saucepans', '2 pcs'],
      ['Silicone Trivet & Colander', '2 pcs'],
    ],
  },
  {
    seq: 4,
    name: 'Baking Sheets & Mixing Bowls',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '2h ago',
    items: [
      ['Half-Sheet Baking Pans', '4 pcs'],
      ['Nesting Mixing Bowls', '5 pcs'],
      ['Measuring Cups & Spatulas', '1 set'],
    ],
  },
  {
    seq: 5,
    name: 'Small Appliances & Blender',
    room: 'Kitchen',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: '3h ago',
    items: [
      ['Countertop Blender', '1 pc'],
      ['4-Slice Toaster', '1 pc'],
      ['Hand Mixer + Beaters', '1 set'],
    ],
  },
  {
    seq: 6,
    name: 'Pantry Dry Goods & Spices',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packing',
    updatedLabel: '15m ago',
    items: [
      ['Spice Jars (Taped Lids)', '24 jars'],
      ['Olive Oil & Vinegars', '4 bottles'],
      ['Sealed Pasta & Rice Bins', '5 pcs'],
    ],
  },
  {
    seq: 7,
    name: 'Food Storage & Lunchboxes',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packing',
    updatedLabel: '50m ago',
    items: [
      ['Glass Meal-Prep Containers', '14 pcs'],
      ['Kids Insulated Lunchboxes', '2 pcs'],
    ],
  },
  {
    seq: 8,
    name: 'Day-One Kitchen Essentials',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'unpacked',
    updatedLabel: 'Just unpacked',
    items: [
      ['Paper Towels & Dish Soap', '1 set', true],
      ['Cutting Board + Chef Knife', '2 pcs', true],
      ['Kids Cups & Utensils', '1 set', true],
    ],
  },
  {
    seq: 42,
    name: 'Cast Iron & Coffee Gear',
    room: 'Kitchen',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '20m ago',
    photos: [
      {
        caption: 'Top layer: wrapped mugs & grinder',
        bg: '#F4E7CE',
        accent: '#D86234',
        title: 'Kitchen Open-First',
        subtitle: 'Mugs, pour-over & grinder',
      },
      {
        caption: 'Bottom layer: 12" skillet & Dutch oven',
        bg: '#E7EFEA',
        accent: '#103F36',
        title: 'Heavy Base Layer',
        subtitle: 'Cast iron wrapped in dish towels',
      },
    ],
    items: [
      ['Lodge 12" Skillet + Dutch Oven', '2 pcs'],
      ['Ceramic Coffee Mugs (Wrapped)', '8 pcs'],
      ['Coffee Brewer + Burr Grinder', '2 pcs'],
      ['Chef Knives (Magnetic Roll)', '1 set'],
    ],
  },

  // ---- LIVING ROOM (7 bins) ----
  {
    seq: 9,
    name: 'Throw Blankets & Pillows',
    room: 'Living Room',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '3h ago',
    items: [
      ['Knit Throw Blankets', '4 pcs'],
      ['Sofa Accent Pillows', '4 pcs'],
    ],
  },
  {
    seq: 10,
    name: 'Framed Family Photos',
    room: 'Living Room',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '4h ago',
    items: [
      ['Gallery Wall Frames (Padded)', '9 frames'],
      ['Mantel Candle Holders', '3 pcs'],
    ],
  },
  {
    seq: 11,
    name: 'Coffee Table Books & Records',
    room: 'Living Room',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Hardcover Design Books', '11 books'],
      ['Vinyl Records (Sleeved)', '18 LPs'],
    ],
  },
  {
    seq: 12,
    name: 'Curtains, Rods & Hardware',
    room: 'Living Room',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Linen Curtain Panels', '6 panels'],
      ['Curtain Brackets & Screws (Bagged)', '1 bag'],
    ],
  },
  {
    seq: 13,
    name: 'Mantel Decor & Vases',
    room: 'Living Room',
    assigneeId: 'mom',
    status: 'packing',
    updatedLabel: '1h ago',
    items: [
      ['Ceramic Vases', '3 pcs'],
      ['Coasters & Serving Tray', '1 set'],
    ],
  },
  {
    seq: 14,
    name: 'TV Mount Bolts & Soundbar',
    room: 'Living Room',
    assigneeId: 'dad',
    status: 'packing',
    updatedLabel: '2h ago',
    items: [
      ['Soundbar + Power Cord', '1 set'],
      ['TV Wall-Mount Hardware Bag', '1 bag'],
    ],
  },
  {
    seq: 19,
    name: 'Media, Routers & Cables',
    room: 'Living Room',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: '1h ago',
    photos: [
      {
        caption: 'Labeled Wi-Fi router & HDMI pouch',
        bg: '#E5EEEB',
        accent: '#548674',
        title: 'Living Room Tech',
        subtitle: 'Router, Apple TV & power bricks',
      },
    ],
    items: [
      ['Wi-Fi Router + Fiber Modem', '1 set'],
      ['HDMI & USB-C Organizer Pouch', '1 bag'],
      ['Apple TV + Remotes', '2 pcs'],
      ['Family Board Games', '5 games'],
    ],
  },

  // ---- PRIMARY BEDROOM (8 bins) ----
  {
    seq: 15,
    name: 'Winter Sweaters & Coats',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Folded Knit Sweaters', '12 pcs'],
      ['Rain Jackets & Fleece', '4 pcs'],
    ],
  },
  {
    seq: 16,
    name: 'Shoes & Boots (Pairs Bagged)',
    room: 'Primary Bedroom',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Running & Trail Shoes', '4 pairs'],
      ['Dress Shoes & Leather Boots', '4 pairs'],
    ],
  },
  {
    seq: 17,
    name: 'Dresser Drawers — Mom',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '5h ago',
    items: [
      ['Athletic Wear & Tees', '1 stack'],
      ['Denim & Work Trousers', '8 pcs'],
    ],
  },
  {
    seq: 18,
    name: 'Dresser Drawers — Dad',
    room: 'Primary Bedroom',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: '5h ago',
    items: [
      ['Button-Downs & Polos', '10 pcs'],
      ['Shorts & Joggers', '8 pcs'],
    ],
  },
  {
    seq: 20,
    name: 'Nightstand Lamps & Chargers',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'packing',
    updatedLabel: '35m ago',
    items: [
      ['Bedside Table Lamps', '2 pcs'],
      ['MagSafe & Watch Chargers', '2 sets'],
      ['Alarm Clock & Reading Glasses', '2 pcs'],
    ],
  },
  {
    seq: 21,
    name: 'Primary Bath Toiletries',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'packing',
    updatedLabel: '45m ago',
    items: [
      ['Hair Dryer & Styling Tools', '2 pcs'],
      ['Toiletries Caddy (Zipped)', '1 bag'],
    ],
  },
  {
    seq: 22,
    name: 'Extra Pillows & Duvet Insert',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'unpacked',
    updatedLabel: 'Today',
    items: [
      ['King Down-Alternative Duvet', '1 pc', true],
      ['Spare Bed Pillows', '2 pcs', true],
    ],
  },
  {
    seq: 34,
    name: 'Bedding & First-Night Linens',
    room: 'Primary Bedroom',
    assigneeId: 'mom',
    status: 'unpacked',
    updatedLabel: 'Yesterday',
    items: [
      ['King Sheet Sets (Freshly Washed)', '2 sets', true],
      ['Bath Towels & Hand Towels', '6 pcs', true],
      ['Bedside Lamps & Bulbs', '2 pcs', false],
    ],
  },

  // ---- MAYA'S ROOM (6 bins) ----
  {
    seq: 23,
    name: 'Maya’s Folded Clothes',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Hoodies & Tees', '14 pcs'],
      ['Jeans & Leggings', '8 pcs'],
    ],
  },
  {
    seq: 24,
    name: 'Plushies & Room Decor',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Stuffed Animals', '10 pcs'],
      ['String Lights & Wall Tapestry', '2 pcs'],
    ],
  },
  {
    seq: 25,
    name: 'Craft Supplies & Yarn',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packed',
    updatedLabel: '4h ago',
    items: [
      ['Crochet Yarn & Hooks', '1 pouch'],
      ['Bead Organizer & Scissors', '2 trays'],
    ],
  },
  {
    seq: 26,
    name: 'Maya’s Shoes & Backpack',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packing',
    updatedLabel: '1h ago',
    items: [
      ['Sneakers & Rain Boots', '3 pairs'],
      ['School Backpack & Folders', '1 set'],
    ],
  },
  {
    seq: 27,
    name: 'Books, Sketchbooks & Art',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packing',
    updatedLabel: '2h ago',
    photos: [
      {
        caption: 'Watercolor kit & chapter books',
        bg: '#FBE9DE',
        accent: '#D86234',
        title: 'Maya’s Shelf Pack',
        subtitle: 'Books, markers & desk lamp',
      },
    ],
    items: [
      ['Hardcover Chapter Books', '16 books'],
      ['Watercolor & Marker Case', '1 case'],
      ['Desk Lamp + Charging Cable', '1 set'],
    ],
  },
  {
    seq: 28,
    name: 'Maya’s Bedding & Nightlight',
    room: 'Maya’s Room',
    assigneeId: 'maya',
    status: 'packed',
    updatedLabel: '6h ago',
    items: [
      ['Twin Quilt & Sheet Set', '2 sets'],
      ['Star Projector Nightlight', '1 pc'],
    ],
  },

  // ---- LEO'S ROOM (6 bins) ----
  {
    seq: 29,
    name: 'Leo’s Clothes & Jerseys',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Soccer Jerseys & Shorts', '6 sets'],
      ['Everyday Shirts & Sweatpants', '12 pcs'],
    ],
  },
  {
    seq: 30,
    name: 'Action Figures & Track Pieces',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Hot Wheels Track Bundle', '1 set'],
      ['Action Figures Bin', '18 pcs'],
    ],
  },
  {
    seq: 31,
    name: 'LEGO Sets & Soccer Gear',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packed',
    updatedLabel: 'Yesterday',
    photos: [
      {
        caption: 'Zipped LEGO bags + cleats on top',
        bg: '#EFE9DC',
        accent: '#8B6B3E',
        title: 'Leo’s Room Pack',
        subtitle: 'LEGO kits, shin guards & cleats',
      },
    ],
    items: [
      ['Sorted LEGO Bags + Manuals', '6 bags'],
      ['Soccer Cleats & Shin Guards', '1 pair'],
      ['Nintendo Switch Dock & Controllers', '1 set'],
    ],
  },
  {
    seq: 32,
    name: 'Picture Books & Comics',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packed',
    updatedLabel: '5h ago',
    items: [
      ['Graphic Novels Stack', '22 books'],
      ['Reading Light', '1 pc'],
    ],
  },
  {
    seq: 33,
    name: 'Leo’s Bedding & Sleeping Bag',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packed',
    updatedLabel: '6h ago',
    items: [
      ['Twin Sheet Set + Comforter', '1 set'],
      ['Camp Sleeping Bag', '1 pc'],
    ],
  },
  {
    seq: 35,
    name: 'Desk & School Supplies',
    room: 'Leo’s Room',
    assigneeId: 'leo',
    status: 'packing',
    updatedLabel: '30m ago',
    items: [
      ['Markers, Pencils & Notebooks', '1 caddy'],
      ['Headphones & Tablet Stand', '2 pcs'],
    ],
  },

  // ---- HOME OFFICE (6 bins) ----
  {
    seq: 36,
    name: 'Monitors & Desk Arms',
    room: 'Home Office',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: '3h ago',
    items: [
      ['Monitor Power Bricks & DP Cables', '4 pcs'],
      ['Desk Clamp Mount Hardware', '1 set'],
    ],
  },
  {
    seq: 37,
    name: 'Tax Folders & Important Docs',
    room: 'Home Office',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Hanging File Folders (2021–2026)', '1 set'],
      ['Home Warranties & Manuals Binder', '1 binder'],
    ],
  },
  {
    seq: 38,
    name: 'Printer, Ink & Paper',
    room: 'Home Office',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Laser Printer + Power Cord', '1 pc'],
      ['Reams of Copy Paper', '2 reams'],
    ],
  },
  {
    seq: 39,
    name: 'Reference Books & Notebooks',
    room: 'Home Office',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '4h ago',
    items: [
      ['Technical & Business Books', '15 books'],
      ['Moleskine Notebooks', '6 pcs'],
    ],
  },
  {
    seq: 40,
    name: 'Podcast Mic, Webcam & Dock',
    room: 'Home Office',
    assigneeId: 'dad',
    status: 'unpacked',
    updatedLabel: 'Today',
    items: [
      ['Thunderbolt Dock + Cables', '1 set', true],
      ['USB Microphone & Boom Arm', '1 set', true],
      ['Mechanical Keyboard + Mouse', '2 pcs', true],
    ],
  },
  {
    seq: 41,
    name: 'Cables, Adapters & Surge Strips',
    room: 'Home Office',
    assigneeId: 'dad',
    status: 'packing',
    updatedLabel: '55m ago',
    items: [
      ['Surge Protectors', '4 pcs'],
      ['Ethernet & Extension Cords', '6 pcs'],
    ],
  },

  // ---- GARAGE (8 bins — includes 6 empty / ready-to-pack totes!) ----
  {
    seq: 43,
    name: 'Power Tools & Drill Batteries',
    room: 'Garage',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['Cordless Drill + Impact Driver', '2 pcs'],
      ['20V Batteries & Charger', '3 pcs'],
      ['Socket & Bit Case', '1 case'],
    ],
  },
  {
    seq: 44,
    name: 'Camping Tents & Lanterns',
    room: 'Garage',
    assigneeId: 'dad',
    status: 'packed',
    updatedLabel: 'Yesterday',
    items: [
      ['4-Person Ozark Tent', '1 pc'],
      ['LED Lanterns & Camp Stove', '3 pcs'],
    ],
  },
  {
    seq: 45,
    name: 'Holiday Lights & Wreaths',
    room: 'Garage',
    assigneeId: 'mom',
    status: 'packed',
    updatedLabel: '2d ago',
    items: [
      ['Warm White String Lights', '6 strands'],
      ['Ornaments (Divided Tray)', '1 box'],
    ],
  },
  {
    seq: 46,
    name: 'Bike Helmets & Tire Pump',
    room: 'Garage',
    assigneeId: 'leo',
    status: 'packing',
    updatedLabel: '2h ago',
    items: [
      ['Family Bike Helmets', '4 pcs'],
      ['Floor Tire Pump & Locks', '3 pcs'],
    ],
  },
  {
    seq: 47,
    name: 'Empty Tote — Ready to Pack',
    room: 'Garage',
    assigneeId: 'dad',
    status: 'empty',
    updatedLabel: 'Delivered clean',
    items: [],
  },
  {
    seq: 48,
    name: 'Empty Tote — Ready to Pack',
    room: 'Garage',
    assigneeId: 'dad',
    status: 'empty',
    updatedLabel: 'Delivered clean',
    items: [],
  },
  {
    seq: 49,
    name: 'Empty Tote — Ready to Pack',
    room: 'Garage',
    assigneeId: 'mom',
    status: 'empty',
    updatedLabel: 'Delivered clean',
    items: [],
  },
  {
    seq: 50,
    name: 'Empty Tote — Ready to Pack',
    room: 'Garage',
    assigneeId: 'mom',
    status: 'empty',
    updatedLabel: 'Delivered clean',
    items: [],
  },
]

function buildSeedBins(): BinRecord[] {
  const regular: BinRecord[] = FIFTY_TOTE_BLUEPRINTS.slice()
    .sort((a, b) => a.seq - b.seq)
    .map((bp) => {
      const code = `BIN-${String(bp.seq).padStart(3, '0')}`
      return {
        code,
        name: bp.name,
        room: bp.room,
        assigneeId: bp.assigneeId,
        status: bp.status,
        isDonation: false,
        updatedLabel: bp.updatedLabel,
        photos: (bp.photos ?? []).map((p, idx) => ({
          id: `ph-${bp.seq}-${idx + 1}`,
          caption: p.caption,
          dataUrl: makeIllustratedPhoto(p.bg, p.accent, p.title, p.subtitle),
        })),
        items: bp.items.map(([name, quantity, unpacked], idx) => ({
          id: `${code.toLowerCase()}-${idx + 1}`,
          name,
          quantity,
          unpacked: Boolean(unpacked),
        })),
      }
    })

  // Ensure exact 50 standard totes + 1 red-lid donation bin = 51 tracked bins
  const donationBin: BinRecord = {
    code: 'DON-001',
    name: 'Local Charity Drop-Off',
    room: 'Donations',
    assigneeId: 'mom',
    status: 'donation',
    isDonation: true,
    updatedLabel: 'Ready for pickup',
    photos: [],
    items: [
      { id: 'don-1', name: 'Gently Used Winter Coats', quantity: '4 pcs' },
      { id: 'don-2', name: 'Outgrown Kids Jackets & Shoes', quantity: '5 pcs' },
      { id: 'don-3', name: 'Extra Mixing Bowls & Bakeware', quantity: '6 pcs' },
    ],
  }

  return [...regular, donationBin]
}

export const INITIAL_DEMO_BINS: BinRecord[] = buildSeedBins()

export const DEMO_BINS: Record<string, BinRecord> = Object.fromEntries(
  INITIAL_DEMO_BINS.map((bin) => [bin.code, bin]),
)

export const DEMO_BIN_CODES = INITIAL_DEMO_BINS.map((bin) => bin.code)

export function normalizeBinCode(rawCode: string): string {
  const cleaned = rawCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')
  if (!cleaned) return 'BIN-042'
  // Preserve explicit codes like DON-01 or normalize BIN-42 -> BIN-042 when already 3 digits
  const match = cleaned.match(/^(BIN|DON|DLY)-?(\d+)$/)
  if (match) {
    if (DEMO_BINS[cleaned]) return cleaned
    const padded = `${match[1]}-${match[2].padStart(3, '0')}`
    if (DEMO_BINS[padded]) return padded
    return cleaned
  }
  return cleaned
}

export function getBinRecord(rawCode: string): BinRecord {
  const code = normalizeBinCode(rawCode)
  if (DEMO_BINS[code]) {
    return DEMO_BINS[code]
  }
  const isDonation = code.startsWith('DON')
  return {
    code,
    name: isDonation ? 'Local Charity Drop-Off' : 'New Claimed Bin',
    room: isDonation ? 'Donations' : 'Kitchen',
    assigneeId: 'mom',
    status: isDonation ? 'donation' : 'packing',
    isDonation,
    updatedLabel: 'Just scanned',
    photos: [],
    items: [],
  }
}
