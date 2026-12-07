import rss from "@astrojs/rss";
import { getCollection } from "astro:content";
import { defaultDescription, siteName } from "../lib/site";

export async function GET(context: { site: URL | undefined }) {
  const posts = (await getCollection("blog")).sort(
    (a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf(),
  );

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
