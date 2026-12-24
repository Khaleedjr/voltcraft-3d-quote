/** A score out of five, e.g. how strong a material is. */
const PropertyBar = ({ value, max = 5, className = 'h-3' }: { value: number; max?: number; className?: string }) => (
  <div className="flex gap-1 w-full max-w-[260px]" role="img" aria-label={`${value} out of ${max}`}>
    {Array.from({ length: max }, (_, i) => (
      <span key={i} className={`flex-1 ${className} ${i < value ? 'bg-gold' : 'bg-ink/10'}`} />
    ))}
  </div>
)

export default PropertyBar
