import { MobileJumpMenu } from "./MobileJumpMenu.tsx";

/** Table of contents of a post on phones and tablets. */
export function PostMobileToc({ items }: { items: Array<{ id: string; text: string }> }) {
  return (
    <MobileJumpMenu title="Table of contents" label="Table of contents">
      <ol>
        {items.map((h) => (
          <li key={h.id}>
            <a href={`#${h.id}`}>{h.text}</a>
          </li>
        ))}
      </ol>
    </MobileJumpMenu>
  );
}
