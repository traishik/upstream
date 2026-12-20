/**
 * Guides live in content/guides/*.md. A guide with `draft: true` is left out of the site entirely
 * (no page, no link, not in the sitemap) unless the build runs with SHOW_DRAFTS=1, for previewing locally:
 *   SHOW_DRAFTS=1 npm run dev
 */
import type { MarkdownInstance } from 'astro';

export interface GuideFrontmatter { title: string; description: string; order?: number; updated?: string; draft?: boolean }
export type Guide = MarkdownInstance<GuideFrontmatter> & { slug: string };

const files = import.meta.glob<MarkdownInstance<GuideFrontmatter>>('../../content/guides/*.md', { eager: true });
const showDrafts = import.meta.env.SHOW_DRAFTS === '1' || process.env.SHOW_DRAFTS === '1';

export function guides(): Guide[] {
  return Object.entries(files)
    .map(([path, g]) => ({ ...g, slug: path.split('/').pop()!.replace(/\.md$/, '') }))
    .filter((g) => showDrafts || !g.frontmatter.draft)
    .sort((a, b) => (a.frontmatter.order ?? 99) - (b.frontmatter.order ?? 99));
}
