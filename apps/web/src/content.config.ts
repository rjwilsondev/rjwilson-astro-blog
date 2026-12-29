import { glob } from "astro/loaders";
import { defineCollection } from "astro:content";
import { z } from "astro/zod";
import { bookSchema } from "./lib/books";

const blogCollection = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/data/posts" }),
  schema: ({ image }) =>
    z
      .object({
        title: z.string(),
        pubDate: z.date(),
        description: z.string(),
        author: z.string().default("Ryan Wilson"),
        cover: image().optional(),
        imageAlt: z.string().optional(),
        tags: z.array(z.string()).default([]),
        draft: z.boolean().default(false),
      })
      .refine((post) => post.cover === undefined || Boolean(post.imageAlt), {
        message: "imageAlt is required when a cover is set",
        path: ["imageAlt"],
      }),
});

const booksCollection = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/data/books" }),
  schema: ({ image }) => bookSchema(image()),
});

export const collections = {
  blog: blogCollection,
  books: booksCollection,
};
