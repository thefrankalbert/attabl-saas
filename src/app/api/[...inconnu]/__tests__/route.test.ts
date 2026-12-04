import { describe, it, expect } from 'vitest';
import { GET, POST } from '../route';

describe('/api inconnu', () => {
  it('repond 404 JSON, quelle que soit la methode', async () => {
    for (const handler of [GET, POST]) {
      const res = handler();
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({ error: 'Not found' });
    }
  });
});
