import { notFound } from "next/navigation";
import { decodeGlossarySlug } from "@/core/glossary/routes";
import { readPageSnapshot } from "@/core/i18n/server";
import { PageInjectionMarker } from "@/core/page-injections/marker";
import { GlossaryTerm, glossaryTermMetadata } from "../term";

type Props = { params: Promise<{ slug: string }> };

async function termRoute(params: Props["params"]) {
  const [snapshot, { slug: segment }] = await Promise.all([
    readPageSnapshot(),
    params,
  ]);
  // The dynamic segment may still be URL-encoded when it reaches the page.
  const slug = decodeGlossarySlug(segment);
  if (!slug) notFound();
  return { snapshot, slug };
}

export async function generateMetadata({ params }: Props) {
  const { snapshot, slug } = await termRoute(params);
  return glossaryTermMetadata(snapshot, slug);
}

export default async function GlossaryTermPage({ params }: Props) {
  const { snapshot, slug } = await termRoute(params);
  return (
    <>
      <PageInjectionMarker type="glossary" />
      <GlossaryTerm snapshot={snapshot} slug={slug} />
    </>
  );
}
