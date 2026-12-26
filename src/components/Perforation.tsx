/** The torn edge of a paper ticket. `bg` is the color behind the ticket. */
export default function Perforation({ bg = "bg-cloud", className = "" }: { bg?: string; className?: string }) {
  return (
    <div aria-hidden className={`relative ${className}`}>
      <span className={`absolute -left-2.5 -top-2.5 size-5 rounded-full ${bg}`} />
      <span className={`absolute -right-2.5 -top-2.5 size-5 rounded-full ${bg}`} />
      <div className="mx-4 border-t-2 border-dashed border-mist" />
    </div>
  );
}
