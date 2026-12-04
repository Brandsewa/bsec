import React from "react";
import type { PolicyBlock, StorefrontProductDetail } from "@bs/domain";
import { RichBlocks } from "@/components/storefront/RichBlocks.tsx";
import { descriptionText, paragraphs } from "@/lib/description-text.ts";

/** The content key a theme uses to place the product's long description (a custom field with the same key wins). */
export const LONG_DESCRIPTION_KEY = "long_description";

/** The long description, formatted when it has formatting; null when the product has none. */
export function longDescriptionBody(product: Pick<StorefrontProductDetail, "descriptionJson">): React.ReactNode {
  const blocks = (product.descriptionJson as { blocks?: unknown } | null)?.blocks;
  if (Array.isArray(blocks) && blocks.length > 0) return <RichBlocks blocks={blocks as PolicyBlock[]} />;
  const text = descriptionText(product.descriptionJson);
  if (!text) return null;
  return (
    <div className="space-y-3">
      {paragraphs(text).map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p}
        </p>
      ))}
    </div>
  );
}
