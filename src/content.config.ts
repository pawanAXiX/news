import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { postSchema } from './lib/schema.mjs';

const posts = defineCollection({
  loader: glob({
    base: './src/content/posts',
    pattern: '**/*.md',
    // Use the filename, not the frontmatter slug, as the collection identity.
    // Duplicate slugs are checked before Astro can merge or overwrite entries.
    generateId: ({ entry }) => entry,
  }),
  schema: postSchema,
});

export const collections = { posts };
