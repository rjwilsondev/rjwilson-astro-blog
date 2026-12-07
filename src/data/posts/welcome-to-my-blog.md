---
layout: "../../layouts/MarkdownPostLayout.astro"
title: "Welcome to my Blog"
pubDate: 2023-12-01
description: "This is the first post of my new Astro blog."
author: "R.J Wilson"
cover: "../../img/swans.jpg"
imageAlt: "A white swan swimming with three cygnets"
tags: ["astro", "blogging", "learning in public"]
---

Welcome to my _new blog_ about learning Astro! Here, I will share my learning journey as I build a new website.

## What I've accomplished

1. **Installing Astro**: First, I created a new Astro project and set up my online accounts.

2. **Making Pages**: I then learned how to make pages by creating new `.astro` files and placing them in the `src/pages/` folder.

3. **Making Blog Posts**: This is my first blog post! I now have Astro pages and Markdown posts!

## What's next

I will finish the Astro tutorial, and then keep adding more posts. Watch this space for more to come.

```html title="PostPreview.html"
<article class="border w-96">
  <img
    class="w-80 mx-auto h-auto mb-2 m-1"
    src="{post.frontmatter.image?.url}"
  />
  <a class="text-lg font-normal" href="{post.url}">{post.frontmatter.title}</a>
  <div class="text-slate-300">{post.frontmatter.description}</div>
  <div class="text-slate-300">
    {new Date(post.frontmatter.pubDate).toDateString()}
  </div>
</article>
```

```js title="line-markers.js" del={2} ins={3-4} {6}
function demo() {
  console.log("this line is marked as deleted");
  // This line and the next one are marked as inserted
  console.log("this is the second inserted line");

  return "this line uses the neutral marker";
}
```

```bash
npm run dev
```

### Markdown headers

If you have headers in the markdown files, you can directly link them in the file.

Markdown Header:

this will generate an implicit id #the-header (replace internal spaces with hyphens and make lowercase).

To navigate to this id, you can create the link like this:

[Link to Header](#what-ive-accomplished)
