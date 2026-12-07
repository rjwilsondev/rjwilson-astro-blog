import rss from "@astrojs/rss";
import { getBlogPosts } from "../lib/posts";
import { defaultDescription, siteName } from "../lib/site";

export async function GET(context: { site: URL | undefined }) {
  const posts = await getBlogPosts();

  if (!context.site) {
    throw new Error(
      "Set site in astro.config.mjs before building the RSS feed.",
    );
  }

  return rss({
    title: siteName,
    description: defaultDescription,
    site: context.site,
    items: posts.map((post) => ({
      title: post.data.title,
      pubDate: post.data.pubDate,
      description: post.data.description,
      link: `/blog/${post.id}`,
    })),
  });
}
