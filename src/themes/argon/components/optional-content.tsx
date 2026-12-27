"use client";

import dynamic from "next/dynamic";

// Public routes share a theme registry. Split at the client boundary so a plain
// post doesn't pay for the builder or access form. Direct visits still get SSR.
export const ManagedPageView = dynamic(() =>
  import("../pages/view").then((module) => module.ManagedPageView),
);
export const ManagedPageSurface = dynamic(() =>
  import("../pages/view").then((module) => module.ManagedPageSurface),
);
export const ManagedPageHeading = dynamic(() =>
  import("../pages/view").then((module) => module.ManagedPageHeading),
);
export const ManagedPageComments = dynamic(() =>
  import("../pages/comments").then((module) => module.ManagedPageComments),
);
export const BuilderContent = dynamic(() =>
  import("../builder/content").then((module) => module.BuilderContent),
);
export const ProtectedArticle = dynamic(() =>
  import("./protected-article").then((module) => module.ProtectedArticle),
);
export const CommentSection = dynamic(() =>
  import("./comments/comment-section").then((module) => module.CommentSection),
);
