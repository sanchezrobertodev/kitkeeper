import DOMPurify from "dompurify";
import { marked } from "marked";
import { useMemo } from "react";
import { api, errorText, fileSrc } from "../api";
import { useStore } from "../store";

/** A video file or a GitHub video upload: on a line of its own, GitHub shows it as a player. */
const videoUrl = /^https:\/\/(?:github\.com\/user-attachments\/assets\/[\w-]+|[^"?#]+\.(?:mp4|webm|mov)(?:[?#][^"]*)?)$/i;
const absolute = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

/** A path in the README (`docs/shot.png`, `./a.gif`, `/assets/b.svg`) inside the README's own folder. */
function localPath(dir: string, src: string) {
  const sep = dir.includes("\\") ? "\\" : "/";
  const parts = dir.split(/[\\/]/);
  let path = src.split(/[?#]/)[0];
  try {
    path = decodeURI(path);
  } catch {
    /* a stray % stays as written */
  }
  for (const p of path.split("/")) {
    if (p === "..") parts.pop();
    else if (p && p !== ".") parts.push(p);
  }
  return parts.join(sep);
}

const resolve = (dir: string, src: string) => (src.startsWith("//") ? `https:${src}` : absolute.test(src) ? src : fileSrc(localPath(dir, src)));

/**
 * GitHub-flavoured Markdown to HTML that can't run anything: DOMPurify strips scripts, handlers and forms,
 * and local images and videos load from the README's folder (the backend lets the webview read it).
 */
function render(text: string, dir: string) {
  // A paragraph that is just a link to itself is a bare URL on its own line.
  const html = marked
    .parse(text, { async: false, gfm: true })
    .replace(/<p><a href="(https:\/\/[^"]+)">\1<\/a><\/p>/g, (m, url: string) =>
      videoUrl.test(url) ? `<video controls preload="metadata" src="${url}"></video>` : m,
    );
  const fix = (node: Element) => {
    for (const attr of ["src", "poster"]) {
      const v = node.getAttribute(attr);
      if (v) node.setAttribute(attr, resolve(dir, v));
    }
    const set = node.getAttribute("srcset");
    if (set) node.setAttribute("srcset", set.split(",").map((c) => c.trim().replace(/^\S+/, (u) => resolve(dir, u))).join(", "));
    if (node.tagName === "IMG") node.setAttribute("loading", "lazy");
  };
  DOMPurify.addHook("afterSanitizeAttributes", fix);
  try {
    return DOMPurify.sanitize(html, {
      ADD_TAGS: ["video", "source"],
      ADD_ATTR: ["controls", "preload", "poster", "srcset", "media"],
      FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "iframe"],
    });
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes", fix);
  }
}

/** A README or SKILL.md drawn the way GitHub shows it, with its images, videos and tables. Links open in the browser. */
export function ReadmeView({ itemId, text, dir }: { itemId: string; text: string; dir: string }) {
  const html = useMemo(() => render(text, dir), [text, dir]);
  return (
    <div
      className="readme"
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest("a");
        if (!a) return;
        // Never let the webview itself navigate; https links open in the browser, the rest do nothing.
        e.preventDefault();
        const href = a.getAttribute("href") ?? "";
        if (href.startsWith("https://")) api.openReadmeLink(itemId, href).catch((err) => useStore.setState({ error: errorText(err) }));
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
