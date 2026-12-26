export default function Loading() {
  return (
    <main aria-busy="true" className="mx-auto w-full max-w-5xl space-y-4 px-4 py-8">
      {[1, 2, 3].map((i) => (
        <div key={i} className="space-y-2">
          <div aria-hidden className="store-skeleton h-4 w-32" />
          <div aria-hidden className="store-skeleton h-6 w-2/3" />
          <div aria-hidden className="store-skeleton h-4 w-full" />
        </div>
      ))}
    </main>
  );
}
