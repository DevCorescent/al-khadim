/**
 * Tiny user-agent classifier for analytics (no dependency). Only coarse
 * buckets are kept: device type, browser family and OS family.
 */
const BOT_RE = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|embedly|quora link|whatsapp|telegrambot|discordbot|slackbot|skypeuripreview|headless|phantomjs|puppeteer|playwright|selenium|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl\/|wget\/|python-requests|python-urllib|axios\/|node-fetch|go-http-client|java\/|okhttp|libwww|httpclient|scrapy|semrush|ahrefs|mj12|dotbot|petalbot|yandex|baiduspider|duckduckbot|applebot|gptbot|ccbot|claudebot|anthropic|perplexity|bytespider|amazonbot/i;

export function isBot(ua: string): boolean {
  return !ua || ua.length < 20 || BOT_RE.test(ua);
}

export function parseUa(ua: string, width?: number): { device: string; browser: string; os: string } {
  const u = ua || '';
  let os = 'Other';
  if (/windows nt/i.test(u)) os = 'Windows';
  else if (/iphone|ipad|ipod/i.test(u)) os = 'iOS';
  else if (/android/i.test(u)) os = 'Android';
  else if (/mac os x|macintosh/i.test(u)) os = 'macOS';
  else if (/cros/i.test(u)) os = 'ChromeOS';
  else if (/linux/i.test(u)) os = 'Linux';

  let browser = 'Other';
  if (/edg(e|a|ios)?\//i.test(u)) browser = 'Edge';
  else if (/opr\/|opera/i.test(u)) browser = 'Opera';
  else if (/samsungbrowser/i.test(u)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(u)) browser = 'Firefox';
  else if (/chrome|crios/i.test(u)) browser = 'Chrome';
  else if (/safari/i.test(u)) browser = 'Safari';

  let device = 'desktop';
  if (/ipad|tablet|kindle|silk|(android(?!.*mobile))/i.test(u)) device = 'tablet';
  else if (/mobi|iphone|ipod|android.*mobile|windows phone/i.test(u)) device = 'mobile';
  else if (width && width < 768) device = 'mobile';
  return { device, browser, os };
}
