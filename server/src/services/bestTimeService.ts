// Suggested posting times, by platform and the brief's industry. There is no engagement data from Meta yet
// (publishing is simulated), so these are general rules of thumb for small businesses: when each kind of
// audience is most likely to be scrolling. Times are local to the person posting; the browser turns them into
// the next upcoming dates.

export type Platform = 'instagram' | 'facebook';
// day: 0 = Sunday ... 6 = Saturday. time: "HH:MM", 24-hour.
export type PostingWindow = { day: number; time: string };
export type BestTimes = { windows: PostingWindow[]; reason: string };

const w = (days: number[], time: string): PostingWindow[] => days.map((day) => ({ day, time }));
const MON = 1, TUE = 2, WED = 3, THU = 4, FRI = 5, SAT = 6, SUN = 0;

const PLATFORM_DEFAULTS: Record<Platform, BestTimes> = {
  instagram: {
    windows: [...w([TUE, WED, THU], '11:00'), ...w([WED, FRI], '19:00')],
    reason: 'Instagram audiences are most active around late morning and in the evening, midweek.',
  },
  facebook: {
    windows: [...w([TUE, WED, THU], '09:00'), ...w([WED], '13:00'), ...w([FRI], '10:00')],
    reason: 'Facebook audiences are most active on weekday mornings and over lunch.',
  },
};

// HOW IT WORKS - Best times table: fixed posting times for each industry. These are rules of thumb, not AI.
const BY_INDUSTRY: Record<string, BestTimes> = {
  'Food & Beverage': {
    windows: [...w([TUE, WED, THU, FRI], '11:00'), ...w([THU, FRI], '17:00'), ...w([SAT], '10:00')],
    reason: 'Just before lunch and dinner, when people are deciding what to eat, and Saturday morning.',
  },
  'Retail & E-commerce': {
    windows: [...w([WED, FRI], '12:00'), ...w([THU, SUN], '19:00')],
    reason: 'Lunch breaks and evenings, when people browse and shop on their phones.',
  },
  'Health & Wellness': {
    windows: [...w([MON, WED], '06:30'), ...w([TUE, THU], '18:00')],
    reason: 'Early mornings and after work, when people plan workouts and healthy routines.',
  },
  'Professional Services': {
    windows: [...w([TUE, WED, THU], '09:00'), ...w([TUE], '13:00')],
    reason: 'Weekday working hours, when business owners and clients are at their desks.',
  },
  Technology: {
    windows: [...w([TUE, WED, THU], '10:00'), ...w([WED], '14:00')],
    reason: 'Midweek working hours, when people read about tools and products for work.',
  },
  Education: {
    windows: [...w([TUE, WED, THU], '15:00'), ...w([SUN], '18:00')],
    reason: 'After school and Sunday evening, when students and parents plan the week ahead.',
  },
  'Travel & Hospitality': {
    windows: [...w([WED, SUN], '19:00'), ...w([THU], '20:00'), ...w([FRI], '12:00')],
    reason: 'Evenings and the run-up to the weekend, when people dream about and plan trips.',
  },
  'Beauty & Fashion': {
    windows: [...w([TUE, WED, THU], '19:00'), ...w([SAT], '11:00')],
    reason: 'Weekday evenings and Saturday late morning, when people browse looks at leisure.',
  },
};

// HOW IT WORKS - Pick best times: use the industry's times, or the platform default if the industry is 'Other'.
export function bestTimesFor(platform: Platform, industry?: string | null): BestTimes {
  return (industry && BY_INDUSTRY[industry]) || PLATFORM_DEFAULTS[platform];
}
