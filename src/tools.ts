import { z } from 'zod';

/**
 * The six tools exposed by this bridge — keep in sync with the hosted server
 * (BaZi Lab private repo, src/lib/mcp/tools.ts). Each call is forwarded to the
 * hosted engine, which owns the actual schemas and computation.
 */

export interface ToolDef {
  name: string;
  description: string;
  /** Raw zod shape (the MCP SDK v1 `server.tool()` API takes a shape, not an object). */
  shape: Record<string, z.ZodTypeAny>;
}

const birthShape: Record<string, z.ZodTypeAny> = {
  gender: z
    .enum(['male', 'female'])
    .describe('Gender. Together with the year-stem polarity it decides the luck-pillar direction.'),
  calendarType: z.enum(['solar', 'lunar']).default('solar').describe('Calendar of the birth date.'),
  birthYear: z.coerce.number().int().min(1900).max(2100).describe('Birth year, e.g. 1990.'),
  birthMonth: z.coerce.number().int().min(1).max(12).describe('Birth month 1-12.'),
  birthDay: z.coerce.number().int().min(1).max(31).describe('Birth day 1-31.'),
  birthHour: z.coerce
    .number()
    .int()
    .min(0)
    .max(23)
    .default(12)
    .describe('Birth hour 0-23 in the birthplace legal clock time. Use 12 when unknown (and set hourUnknown).'),
  birthMinute: z.coerce.number().int().min(0).max(59).default(0).describe('Birth minute 0-59.'),
  hourUnknown: z.boolean().optional().describe('True when the birth time is unknown.'),
  longitude: z.coerce
    .number()
    .min(-180)
    .max(180)
    .default(120)
    .describe(
      'Birthplace longitude in degrees, east positive. Pass it whenever known — together with country it drives the precise true solar time correction.'
    ),
  location: z.string().max(80).optional().describe('Birthplace name, e.g. "Beijing" or "Chengdu".'),
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .optional()
    .describe(
      'ISO 3166-1 alpha-2 country code, e.g. "CN". Decides the legal timezone including historical DST (e.g. China 1986-1991).'
    ),
  timezone: z.string().optional().describe('IANA timezone, e.g. "America/New_York". Optional when country is given.'),
};

const birthObject = z.object(birthShape).describe('Birth data of one person.');

export const TOOLS: ToolDef[] = [
  {
    name: 'calculate_chart',
    description:
      'Calculate a BaZi Four Pillars chart from birth data. The engine applies the true solar time correction ' +
      '(birthplace legal timezone, including historical DST, plus longitude) and returns the four pillars with ' +
      'ten gods, day master element and zodiac. Never compute pillars from memory — call this.',
    shape: { birth: birthObject },
  },
  {
    name: 'luck_pillars',
    description:
      'Compute the ten 10-year luck pillars (大运): direction, start age, day-master strength with ' +
      'favourable/unfavourable elements, and the best and worst years on a fixed 0-100 scale. ' +
      'Use for any question about timing, luck cycles, good or bad years.',
    shape: { birth: birthObject },
  },
  {
    name: 'life_trajectory',
    description:
      'Year-by-year life trajectory for roughly 96 years: one OHLC candle per year on a fixed 0-100 scale ' +
      '(deterministic, comparable across people). Same birth data as calculate_chart.',
    shape: { birth: birthObject },
  },
  {
    name: 'match_compatibility',
    description:
      'Score love compatibility (0-100) between two people: their year-branch relation (six harmony, triple ' +
      'harmony, clash, harm) and the two day masters. Call once with both birth datasets.',
    shape: {
      personA: birthObject.describe('Birth data of the first person.'),
      personB: birthObject.describe('Birth data of the second person.'),
    },
  },
  {
    name: 'get_almanac',
    description:
      'Chinese almanac (黄历) for a date range: day pillar, lunar date and the do (宜) / avoid (忌) lists. ' +
      'For "which day is good for X", pass activity as an almanac term, e.g. 移徙/入宅 (moving house), ' +
      '嫁娶 (wedding), 开市 (opening a business), 立券/交易 (signing contracts). Max 31 days per call.',
    shape: {
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('Start date, YYYY-MM-DD.'),
      days: z.coerce.number().int().min(1).max(31).default(1).describe('How many days to list (1-31).'),
      activity: z.string().max(8).optional().describe('Optional almanac term to match, e.g. 嫁娶.'),
    },
  },
  {
    name: 'search_knowledge',
    description:
      "Search BaZi Lab's own bilingual guides — ten gods, true solar time, BaZi basics, luck pillars and " +
      'blog articles — for concept explanations. Returns excerpts with absolute page URLs; it does not search the web.',
    shape: {
      query: z.string().min(1).max(120).describe('A short query with the key BaZi terms, in English or Chinese.'),
      locale: z.enum(['en', 'zh']).default('en').describe('Language of the guides to search.'),
    },
  },
];
