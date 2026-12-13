import { Image as ImageIcon } from "lucide-react";

/** Square product picture for order lines, with a placeholder when there is none. Decorative: the name sits next to it. */
export function ProductThumb({ src }: { src?: string | null | undefined }) {
  return (
    <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
      {src ? <img src={src} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
    </div>
  );
}
