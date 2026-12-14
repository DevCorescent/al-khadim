/**
 * Renders schema.org JSON-LD. `<` is escaped so text from the database can
 * never close the script element.
 */
export default function JsonLd({ data }: { data: Record<string, any> | (Record<string, any> | null)[] | null }) {
  const items = (Array.isArray(data) ? data : [data]).filter(Boolean) as Record<string, any>[];
  if (!items.length) return null;
  return (
    <>
      {items.map((d, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(d).replace(/</g, '\\u003c') }}
        />
      ))}
    </>
  );
}
