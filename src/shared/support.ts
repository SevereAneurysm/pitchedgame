// Where players send problems and privacy requests.

/** A subreddit that Pitched's maker moderates. PRIVACY.md, TERMS.md and README.md name it too. */
export const SUPPORT_SUBREDDIT = 'PitchedGame';

/** Opens a message to that subreddit's moderators. */
export const REPORT_URL = `https://www.reddit.com/message/compose/?to=/r/${SUPPORT_SUBREDDIT}&subject=${encodeURIComponent('Pitched: problem report')}`;
