// /ads.txt: tells ad buyers which ad accounts may sell space on this site (IAB standard).
// Lists the AdSense publisher from config/ads.yaml; until one is set it says so, which is valid.
import type { APIRoute } from 'astro';
import { adsenseClient } from '@/lib/ads';
import { isEnabled } from '@/lib/modules';

export const GET: APIRoute = () => {
  const client = isEnabled('ads') ? adsenseClient() : '';
  const body = client
    ? `google.com, ${client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`
    : '# No ad networks are authorised to sell space on this site yet.\n';
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
