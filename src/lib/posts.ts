import { getCollection } from 'astro:content';
import { publishedEntries, topicPages } from './site.mjs';

export async function getPublishedPosts() {
  return publishedEntries(await getCollection('posts'));
}

export async function getTopicPages() {
  return topicPages(await getPublishedPosts());
}
