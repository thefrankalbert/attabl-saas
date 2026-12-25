import { shouldServeStreamingMetadata } from 'next/dist/server/lib/streaming-metadata';
import { expect, it } from 'vitest';
import nextConfig from '../../next.config.mjs';

it.each([
  ['Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', false],
  ['Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', false],
  ['WhatsApp/2.23.20.0', false],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Safari/604.1', true],
])('%s: metadonnees envoyees apres coup = %s', (userAgent, streamed) => {
  expect(shouldServeStreamingMetadata(userAgent, nextConfig.htmlLimitedBots?.source)).toBe(
    streamed,
  );
});
