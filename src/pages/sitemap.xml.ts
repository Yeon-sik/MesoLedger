import type { APIRoute } from 'astro'
import { articles } from '../content'
import { href } from '../site'
export const GET: APIRoute = ({ site }) =>
  new Response(
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      ['', ...Object.keys(articles)]
        .map((path) => '<url><loc>' + new URL(href(path ? path + '/' : ''), site).href + '</loc></url>')
        .join('') +
      '</urlset>',
    { headers: { 'Content-Type': 'application/xml' } },
  )
